/**
 * Tiny, data-driven state machine helper. The API uses it to *enforce* transitions
 * (illegal → HTTP 409 INVALID_STATE_TRANSITION); the apps use it to decide which buttons to show.
 */
import type { Actor } from '../enums';

export type Transition<S extends string> = {
	from: S;
	to: S;
	/** Who may make this change. */
	actors: readonly Actor[];
	/** Plain-English reason, used in docs and audit logs. */
	description: string;
};

export class InvalidTransitionError extends Error {
	override name = 'InvalidTransitionError';
	readonly code = 'INVALID_STATE_TRANSITION';

	constructor(
		readonly machine: string,
		readonly from: string,
		readonly to: string,
		readonly actor: Actor,
	) {
		super(`${machine}: ${actor} cannot change status from ${from} to ${to}`);
	}
}

export type StateMachine<S extends string> = {
	name: string;
	states: readonly S[];
	initial: S;
	terminal: readonly S[];
	transitions: readonly Transition<S>[];
	/** True if `actor` may move from `from` to `to`. */
	can(from: S, to: S, actor: Actor): boolean;
	/** Throws InvalidTransitionError unless the move is allowed. Returns the transition. */
	assert(from: S, to: S, actor: Actor): Transition<S>;
	/** Statuses `actor` may move to from `from` (drives which buttons an app shows). */
	next(from: S, actor: Actor): S[];
	isTerminal(state: S): boolean;
};

export function defineMachine<S extends string>(config: {
	name: string;
	states: readonly S[];
	initial: S;
	terminal: readonly S[];
	transitions: readonly Transition<S>[];
}): StateMachine<S> {
	const find = (from: S, to: S) => config.transitions.find((t) => t.from === from && t.to === to);
	const machine: StateMachine<S> = {
		...config,
		can: (from, to, actor) => find(from, to)?.actors.includes(actor) ?? false,
		assert: (from, to, actor) => {
			const transition = find(from, to);
			if (!transition || !transition.actors.includes(actor)) {
				throw new InvalidTransitionError(config.name, from, to, actor);
			}
			return transition;
		},
		next: (from, actor) =>
			config.transitions
				.filter((t) => t.from === from && t.actors.includes(actor))
				.map((t) => t.to),
		isTerminal: (state) => config.terminal.includes(state),
	};
	return machine;
}
