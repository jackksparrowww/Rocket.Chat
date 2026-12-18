import { settings } from '../../settings';
import { SystemLogger } from '../logger/system';
import type { ILoginAttempt } from './ILoginAttempt';

export const logFailedLoginAttempts = (login: ILoginAttempt): void => {
	if (!settings.get('Login_Logs_Enabled')) {
		return;
	}

	let user = 'unknown';
	const firstArg = login.methodArguments[0];
	const argUsername = typeof firstArg === 'string' ? undefined : firstArg?.user?.username;
	if (argUsername && settings.get('Login_Logs_Username')) {
		user = argUsername;
	}
	const { connection } = login;
	let { clientAddress } = connection;
	if (!settings.get('Login_Logs_ClientIp')) {
		clientAddress = '-';
	}
	let forwardedFor = connection.httpHeaders?.['x-forwarded-for'];
	let realIp = connection.httpHeaders?.['x-real-ip'];
	if (!settings.get('Login_Logs_ForwardedForIp')) {
		forwardedFor = '-';
		realIp = '-';
	}
	let userAgent = connection.httpHeaders?.['user-agent'];
	if (!settings.get('Login_Logs_UserAgent')) {
		userAgent = '-';
	}
	SystemLogger.info({
		msg: 'Failed login detected',
		user,
		clientAddress,
		forwardedFor,
		realIp,
		userAgent,
	});
};
