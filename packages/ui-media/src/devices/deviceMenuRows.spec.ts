import { deviceMenuRows, deviceMenuSelection, selectedDevice } from './deviceMenuRows.js';

const device = (deviceId: string, label: string, groupId = deviceId, kind: MediaDeviceKind = 'audioinput') =>
	({ deviceId, label, groupId, kind }) as MediaDeviceInfo;

describe('deviceMenuRows', () => {
	it('puts the system default first, drops its twin and cleans up the names', () => {
		expect(
			deviceMenuRows(
				[
					device('usb', 'Headset (05ac:1107)'),
					device('built-in', 'MacBook Pro Microphone', 'g1'),
					device('default', 'Default - MacBook Pro Microphone', 'g1'),
				],
				'audioinput',
			),
		).toEqual([
			{ id: 'default', name: 'MacBook Pro Microphone', systemDefault: true },
			{ id: 'usb', name: 'Headset', systemDefault: false },
		]);
	});

	it('offers only the devices of the kind asked for', () => {
		expect(deviceMenuRows([device('mic', 'Mic'), device('cam', 'Cam', 'cam', 'videoinput')], 'videoinput')).toEqual([
			{ id: 'cam', name: 'Cam', systemDefault: false },
		]);
	});
});

describe('selectedDevice', () => {
	const rows = deviceMenuRows([device('a', 'A'), device('b', 'B')], 'audioinput');

	it('is the chosen device, or the first on offer when nothing was chosen', () => {
		expect(selectedDevice(rows, 'b')?.id).toBe('b');
		expect(selectedDevice(rows, undefined)?.id).toBe('a');
	});

	// A device chosen before it was unplugged is not replaced by another in the reader's name.
	it('is nothing when the chosen device is gone', () => {
		expect(selectedDevice(rows, 'gone')).toBeUndefined();
	});

	// Firefox and Safari's microphone enumerate no `default` alias row, so `default` shares no group; the menu's
	// first concrete row is the browser's own default, whose id arrival leaves opaque.
	it("falls back to the first row when `default` matches no row, as on Firefox/Safari's enumeration", () => {
		const firefox = deviceMenuRows([device('opaque-1', 'Built-in Microphone', 'g1'), device('opaque-2', 'Headset', 'g2')], 'audioinput');
		const groups = new Map([
			['opaque-1', 'g1'],
			['opaque-2', 'g2'],
		]);

		expect(firefox.some((row) => row.id === 'default')).toBe(false);
		expect(selectedDevice(firefox, 'default', groups)).toBe(firefox[0]);
	});

	it('still resolves `default` to the alias row when one is on offer, as on Chrome', () => {
		const chrome = deviceMenuRows(
			[device('default', 'Default - Built-in', 'g1'), device('built-in', 'Built-in', 'g1'), device('usb', 'Headset', 'g2')],
			'audioinput',
		);
		const groups = new Map([
			['default', 'g1'],
			['built-in', 'g1'],
			['usb', 'g2'],
		]);

		expect(selectedDevice(chrome, 'default', groups)?.id).toBe('default');
	});

	it('keeps returning nothing for a gone concrete id that is not the default alias', () => {
		const firefox = deviceMenuRows([device('opaque-1', 'Built-in Microphone', 'g1'), device('opaque-2', 'Headset', 'g2')], 'audioinput');
		const groups = new Map([
			['opaque-1', 'g1'],
			['opaque-2', 'g2'],
		]);

		expect(selectedDevice(firefox, 'gone', groups)).toBeUndefined();
	});
});

describe('deviceMenuSelection', () => {
	// A call asked for `default` reports the concrete device it opened, which the menu lists as the alias.
	it('marks the system default when the device in use is its twin', () => {
		const devices = [device('default', 'Default - Built-in', 'g1'), device('built-in', 'Built-in', 'g1'), device('usb', 'Headset')];

		expect(deviceMenuSelection({ devices, selectedIds: { audioinput: 'built-in' } }, 'audioinput').selected?.id).toBe('default');
	});

	it("does not take the speaker's `default` for the microphone's", () => {
		const devices = [
			device('default', 'Default - Built-in', 'g1'),
			device('built-in', 'Built-in', 'g1'),
			device('default', 'Default - Headphones', 'g2', 'audiooutput'),
		];

		expect(deviceMenuSelection({ devices, selectedIds: { audioinput: 'built-in' } }, 'audioinput').selected?.id).toBe('default');
	});
});
