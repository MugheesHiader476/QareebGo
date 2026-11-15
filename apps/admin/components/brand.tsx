import Image from 'next/image';

export function Brand({ subtitle = 'Admin' }: { subtitle?: string }) {
	return (
		<span className="flex items-center gap-2.5">
			<Image src="/brand/qareebgo-symbol.svg" alt="" width={36} height={36} priority unoptimized />
			<span className="leading-tight">
				<span className="block text-lg font-extrabold tracking-tight text-ink-strong">
					Qareeb<span className="text-brand-600">Go</span>
				</span>
				<span className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
					{subtitle}
				</span>
			</span>
		</span>
	);
}
