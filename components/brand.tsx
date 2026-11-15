import Image from 'next/image';
import Link from 'next/link';

export function Brand() {
	return (
		<Link href="/" className="brand" aria-label="QareebGo home">
			<Image
				className="brand-symbol"
				src="/brand/qareebgo-symbol.svg"
				alt=""
				width={44}
				height={44}
				priority
				unoptimized
			/>
			<span>
				Qareeb<span className="text-brand">Go</span>
			</span>
		</Link>
	);
}
