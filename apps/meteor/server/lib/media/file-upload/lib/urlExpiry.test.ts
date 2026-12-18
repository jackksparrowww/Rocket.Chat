import { describe, it } from 'node:test';

import { expect } from 'chai';

import {
	MAX_URL_EXPIRY_TIME_SPAN_SECONDS,
	MIN_URL_EXPIRY_TIME_SPAN_SECONDS,
	URL_EXPIRY_FALLBACK_SECONDS,
	getUrlExpiryTimeSpanWithFallback,
} from './urlExpiry';

describe('getUrlExpiryTimeSpanWithFallback', () => {
	it('uses fallback when configured value is below minimum', () => {
		expect(getUrlExpiryTimeSpanWithFallback(0)).to.equal(URL_EXPIRY_FALLBACK_SECONDS);
		expect(getUrlExpiryTimeSpanWithFallback(3)).to.equal(URL_EXPIRY_FALLBACK_SECONDS);
		expect(getUrlExpiryTimeSpanWithFallback(-1)).to.equal(URL_EXPIRY_FALLBACK_SECONDS);
	});

	it('uses configured value when at or above minimum and at or below the maximum', () => {
		expect(getUrlExpiryTimeSpanWithFallback(MIN_URL_EXPIRY_TIME_SPAN_SECONDS)).to.equal(MIN_URL_EXPIRY_TIME_SPAN_SECONDS);
		expect(getUrlExpiryTimeSpanWithFallback(300)).to.equal(300);
		expect(getUrlExpiryTimeSpanWithFallback(MAX_URL_EXPIRY_TIME_SPAN_SECONDS)).to.equal(MAX_URL_EXPIRY_TIME_SPAN_SECONDS);
	});

	it('clamps the value to the maximum when above it (S3/AWS SDK v3 presigner rejects > 7 days)', () => {
		expect(getUrlExpiryTimeSpanWithFallback(MAX_URL_EXPIRY_TIME_SPAN_SECONDS + 1)).to.equal(MAX_URL_EXPIRY_TIME_SPAN_SECONDS);
		expect(getUrlExpiryTimeSpanWithFallback(2592000)).to.equal(MAX_URL_EXPIRY_TIME_SPAN_SECONDS);
		expect(getUrlExpiryTimeSpanWithFallback(Number.MAX_SAFE_INTEGER)).to.equal(MAX_URL_EXPIRY_TIME_SPAN_SECONDS);
	});
});
