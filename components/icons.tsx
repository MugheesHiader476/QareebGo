import type { SVGProps } from 'react';

const paths = {
	arrow: 'M4 12h16m-6-6 6 6-6 6',
	chevron: 'm6 9 6 6 6-6',
	search: 'm21 21-4.4-4.4M19 10.5a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0',
	pin: 'M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 1 1 16 0ZM15 10a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
	bag: 'M5 7h14l1 14H4L5 7Zm3 0V5a4 4 0 0 1 8 0v2',
	plus: 'M12 5v14M5 12h14',
	minus: 'M5 12h14',
	close: 'm6 6 12 12M6 18 18 6',
	clock: 'M12 8v4l3 2M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0',
	leaf: 'M20 3C9 2 3 6 4 13s11 9 15 1c2-4 1-11 1-11ZM4 21 16 9',
	truck:
		'M1 4h14v13H1V4Zm14 5h4l4 5v3h-8M8 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0Zm14 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
	check: 'm5 12 4 4L19 6',
	star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z',
	store:
		'M3 10v11h18V10M2 10l2-7h16l2 7M2 10c0 4 5 4 5 0 0 4 5 4 5 0 0 4 5 4 5 0 0 4 5 4 5 0M9 21v-7h6v7',
	bread: 'M4 10C-1 6 6 0 12 4c6-4 13 2 8 6v10H4V10Zm4-3 2 3m4-3 2 3',
	milk: 'M8 2h8v4l3 5v11H5V11l3-5V2Zm0 4h8M5 11h14M8 15h3',
	apple:
		'M12 6c-8-4-12 4-8 12 3 6 6 2 8 2s5 4 8-2c4-8 0-16-8-12Zm0 0c0-3 2-5 5-5M9 2l3 4',
	home: 'm3 10 9-8 9 8v12H3V10Zm6 12v-8h6v8',
	coffee:
		'M3 8h13v8a5 5 0 0 1-5 5H8a5 5 0 0 1-5-5V8Zm13 0h2a4 4 0 0 1 0 8h-2M6 1v3m4-3v3m4-3v3',
	menu: 'M4 6h16M4 12h16M4 18h16',
	heart:
		'M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z',
} satisfies Record<string, string>;

export type IconName = keyof typeof paths;

export function Icon({
	name,
	...props
}: SVGProps<SVGSVGElement> & { name: IconName }) {
	return (
		<svg
			width="20"
			height="20"
			viewBox="0 0 24 24"
			fill="none"
			stroke="currentColor"
			strokeWidth="1.7"
			strokeLinecap="round"
			strokeLinejoin="round"
			aria-hidden="true"
			{...props}>
			<path d={paths[name]} />
		</svg>
	);
}
