export const mediaCallQueryKeys = {
	all: ['mediaCall'] as const,
	peerAutocomplete: (context: string, filter: string) => [...mediaCallQueryKeys.all, 'peerAutocomplete', context, filter] as const,
};
