import Image from 'next/image';

export function Brand({
	subtitle = 'Admin',
	dark = false,
}: {
	subtitle?: string;
	/** On the dark sidebar: white name, light-teal "Go". */
	dark?: boolean;
}) {
	return (
		<span className="flex items-center gap-2.5">
			<Image src="/brand/qareebgo-symbol.svg" alt="" width={36} height={36} priority unoptimized />
			<span className="leading-tight">
				<span
					className={`block text-lg font-extrabold tracking-tight ${dark ? 'text-white' : 'text-ink-strong'}`}>
					Qareeb<span className={dark ? 'text-brand-300' : 'text-brand-600'}>Go</span>
				</span>
				<span
					className={`block text-xs font-semibold uppercase tracking-wider ${dark ? 'text-white/60' : 'text-ink-muted'}`}>
					{subtitle}
				</span>
			</span>
		</span>
	);
}
