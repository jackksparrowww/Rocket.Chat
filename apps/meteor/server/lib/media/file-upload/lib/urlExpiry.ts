export const MIN_URL_EXPIRY_TIME_SPAN_SECONDS = 5;
export const URL_EXPIRY_FALLBACK_SECONDS = 900;
export const MAX_URL_EXPIRY_TIME_SPAN_SECONDS = 604800;

export const getUrlExpiryTimeSpanWithFallback = (configuredValue: number): number => {
	if (configuredValue < MIN_URL_EXPIRY_TIME_SPAN_SECONDS) {
		return URL_EXPIRY_FALLBACK_SECONDS;
	}

	return Math.min(configuredValue, MAX_URL_EXPIRY_TIME_SPAN_SECONDS);
};
