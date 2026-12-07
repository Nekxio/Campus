import { toDateInput } from '#lib/teaching/calendar.js';
import { checkDailyCalendar } from './commands.js';

const storageKey = 'campus:calendar-check';
const retryDelay = 30_000;

type CheckResult = { changed: boolean; retryAt?: number };
type DailyCheck = {
	key: string;
	attempts: number;
	inFlight?: Promise<CheckResult>;
	result?: CheckResult;
};

let current: DailyCheck | undefined;

const readSuccessfulCheck = () => {
	try {
		return sessionStorage.getItem(storageKey);
	} catch {
		return null;
	}
};

const saveSuccessfulCheck = (key: string) => {
	try {
		sessionStorage.setItem(storageKey, key);
	} catch {
		// In-memory checks still cover navigation when browser storage is disabled.
	}
};

const request = async (check: DailyCheck) => {
	try {
		check.result = await checkDailyCalendar();
		if (current === check) saveSuccessfulCheck(check.key);
	} catch {
		check.result = { changed: false, retryAt: check.attempts === 1 ? Date.now() + retryDelay : undefined };
	} finally {
		check.inFlight = undefined;
	}
	return check.result;
};

export const checkCalendarForSession = (session: string) => {
	const now = new Date();
	const key = JSON.stringify([session, toDateInput(now.toISOString()).slice(0, 10)]);
	if (current?.key !== key) {
		current = {
			key,
			attempts: 0,
			result: readSuccessfulCheck() === key ? { changed: false } : undefined
		};
	}
	if (current.inFlight) return current.inFlight;
	if (current.result && (current.result.retryAt === undefined || current.result.retryAt > now.getTime())) {
		return Promise.resolve(current.result);
	}
	current.attempts += 1;
	current.inFlight = request(current);
	return current.inFlight;
};
