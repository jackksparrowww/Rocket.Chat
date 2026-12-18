import { mockAppRoot } from '@rocket.chat/mock-providers';
import { render, screen } from '@testing-library/react';
import { userEvent } from '@testing-library/user-event';
import { axe } from 'jest-axe';

import DeviceMenu from './DeviceMenu.js';
import type { DeviceMenuChoices } from './DeviceMenu.js';
import { DeviceSelectionProvider } from './DeviceSelectionContext.js';

const cameraDevices = [
	{ deviceId: 'brio', kind: 'videoinput', label: 'Logitech BRIO (046d:085e)', groupId: 'brio' },
] as unknown as MediaDeviceInfo[];

const renderMenu = (
	choices: DeviceMenuChoices[] = [],
	{
		devices = cameraDevices,
		selectedIds = { videoinput: 'brio' },
		kinds = ['videoinput'],
		select = jest.fn(),
		title = 'Camera',
	}: {
		devices?: MediaDeviceInfo[];
		selectedIds?: Partial<Record<MediaDeviceKind, string>>;
		kinds?: MediaDeviceKind[];
		select?: jest.Mock;
		title?: string;
	} = {},
) =>
	render(
		<DeviceSelectionProvider value={{ devices, selectedIds, select }}>
			<DeviceMenu kinds={kinds} title={title} placement='top-end' choices={choices} button={<button type='button' />} />
		</DeviceSelectionProvider>,
		{ wrapper: mockAppRoot().build() },
	);

const qualities = (onSelect: jest.Mock): DeviceMenuChoices => ({
	title: 'Resolution',
	choices: [
		{ id: 'auto', name: 'Auto', selected: true, onSelect },
		{ id: 'h720', name: '720p', note: 'Sending 720p', selected: false, onSelect },
	],
});

// The choices share the menu with the devices, so picking one must not be mistaken for picking a device.
it('offers the choices under the devices, and picks one without switching the device', async () => {
	const onSelect = jest.fn();
	const select = jest.fn();
	renderMenu([qualities(onSelect)], { select });

	await userEvent.click(screen.getByRole('button', { name: 'Camera' }));
	expect(await screen.findByText('Logitech BRIO')).toBeInTheDocument();
	expect(screen.getByText('Sending 720p')).toBeInTheDocument();

	await userEvent.click(screen.getByText('720p'));

	expect(onSelect).toHaveBeenCalledTimes(1);
	expect(select).not.toHaveBeenCalled();
});

it('does nothing for the choice already in use', async () => {
	const onSelect = jest.fn();
	renderMenu([qualities(onSelect)]);

	await userEvent.click(screen.getByRole('button', { name: 'Camera' }));
	await userEvent.click(await screen.findByText('Auto'));

	expect(onSelect).not.toHaveBeenCalled();
});

it('offers a disabled choice as unavailable', async () => {
	const onSelect = jest.fn();
	renderMenu([{ title: 'Resolution', choices: [{ id: 'h720', name: '720p', selected: false, disabled: true, onSelect }] }]);

	await userEvent.click(screen.getByRole('button', { name: 'Camera' }));

	expect(await screen.findByRole('menuitemcheckbox', { name: /720p/ })).toHaveAttribute('aria-disabled', 'true');
});

// Screen readers only hear which row is in use from the menu, not from the radio.
it('marks the device and the choice in use as checked, and nothing else', async () => {
	const onSelect = jest.fn();
	renderMenu([qualities(onSelect)]);

	await userEvent.click(screen.getByRole('button', { name: 'Camera' }));

	expect(await screen.findByRole('menuitemcheckbox', { name: /Logitech BRIO/ })).toHaveAttribute('aria-checked', 'true');
	expect(screen.getByRole('menuitemcheckbox', { name: /Auto/ })).toHaveAttribute('aria-checked', 'true');
	expect(screen.getByRole('menuitemcheckbox', { name: /720p/ })).toHaveAttribute('aria-checked', 'false');
});

it('closes a menu of one kind once something is chosen, as before', async () => {
	const onSelect = jest.fn();
	renderMenu([qualities(onSelect)]);

	await userEvent.click(screen.getByRole('button', { name: 'Camera' }));
	await userEvent.click(await screen.findByText('720p'));

	expect(onSelect).toHaveBeenCalledTimes(1);
	expect(screen.queryByRole('menu')).not.toBeInTheDocument();
});

// Firefox and Safari's microphone enumerate no `default` alias row, so the speaker in use — whose chosen id stays
// the literal `'default'` for the whole call, since no publish event overwrites it — would otherwise mark no row.
// The first concrete row is the browser's own default device, the hardware actually in use.
describe('Firefox/Safari-style enumeration', () => {
	const firefoxSpeakers = [
		{ deviceId: 'opaque-1', kind: 'audiooutput', label: 'Built-in Speakers', groupId: 'g1' },
		{ deviceId: 'opaque-2', kind: 'audiooutput', label: 'Headset', groupId: 'g2' },
	] as unknown as MediaDeviceInfo[];

	it('marks the first concrete row as in use when the chosen id is `default` and no alias row is on offer', async () => {
		renderMenu([], {
			devices: firefoxSpeakers,
			selectedIds: { audiooutput: 'default' },
			kinds: ['audiooutput'],
			title: 'Speaker',
		});

		await userEvent.click(screen.getByRole('button', { name: 'Speaker' }));

		expect(await screen.findByRole('menuitemcheckbox', { name: /Built-in Speakers/ })).toHaveAttribute('aria-checked', 'true');
		expect(screen.getByRole('menuitemcheckbox', { name: /Headset/ })).toHaveAttribute('aria-checked', 'false');
	});

	it('does not switch when the in-use default row is re-picked, with no alias row', async () => {
		const select = jest.fn();
		renderMenu([], {
			devices: firefoxSpeakers,
			selectedIds: { audiooutput: 'default' },
			kinds: ['audiooutput'],
			title: 'Speaker',
			select,
		});

		await userEvent.click(screen.getByRole('button', { name: 'Speaker' }));
		await userEvent.click(await screen.findByRole('menuitemcheckbox', { name: /Built-in Speakers/ }));

		// Re-picking the in-use device must not switch — it would restart no track and is no choice.
		expect(select).not.toHaveBeenCalled();
	});

	it('is accessible to screen readers when the default row is resolved to the first concrete row', async () => {
		const { container } = renderMenu([], {
			devices: firefoxSpeakers,
			selectedIds: { audiooutput: 'default' },
			kinds: ['audiooutput'],
			title: 'Speaker',
		});

		await userEvent.click(screen.getByRole('button', { name: 'Speaker' }));
		expect(await screen.findByRole('menuitemcheckbox', { name: /Built-in Speakers/ })).toBeInTheDocument();

		expect(await axe(container)).toHaveNoViolations();
	});

	it('keeps cross-kind isolation: each kind resolves its own `default` to its own first concrete row', async () => {
		const devices = [
			{ deviceId: 'mic-1', kind: 'audioinput', label: 'Built-in Microphone', groupId: 'gm1' },
			{ deviceId: 'spk-1', kind: 'audiooutput', label: 'Built-in Speakers', groupId: 'gs1' },
			{ deviceId: 'spk-2', kind: 'audiooutput', label: 'Headset', groupId: 'gs2' },
		] as unknown as MediaDeviceInfo[];

		renderMenu([], {
			devices,
			selectedIds: { audioinput: 'default', audiooutput: 'default' },
			kinds: ['audioinput', 'audiooutput'],
			title: 'Audio',
		});

		await userEvent.click(screen.getByRole('button', { name: 'Audio' }));

		expect(await screen.findByRole('menuitemcheckbox', { name: /Built-in Microphone/ })).toHaveAttribute('aria-checked', 'true');
		expect(screen.getByRole('menuitemcheckbox', { name: /Built-in Speakers/ })).toHaveAttribute('aria-checked', 'true');
		expect(screen.getByRole('menuitemcheckbox', { name: /Headset/ })).toHaveAttribute('aria-checked', 'false');
	});
});
