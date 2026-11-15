'use client';

import { useActionState } from 'react';
import { buttonClass, FieldError, inputClass } from '@/components/auth-card';
import { loginAction, type FormState } from '../actions';

export function LoginForm({ next }: { next: string }) {
	const [state, action, pending] = useActionState<FormState, FormData>(loginAction, {});
	return (
		<form action={action} className="space-y-4" noValidate>
			<input type="hidden" name="next" value={next} />
			<FieldError message={state.error} />
			<div>
				<label htmlFor="email" className="mb-1.5 block text-sm font-semibold text-ink-strong">
					Work email
				</label>
				<input
					id="email"
					name="email"
					type="email"
					autoComplete="username"
					required
					defaultValue={state.email}
					className={inputClass}
					placeholder="name@qareebgo.pk"
				/>
			</div>
			<div>
				<label htmlFor="password" className="mb-1.5 block text-sm font-semibold text-ink-strong">
					Password
				</label>
				<input
					id="password"
					name="password"
					type="password"
					autoComplete="current-password"
					required
					className={inputClass}
				/>
			</div>
			<button type="submit" className={buttonClass} disabled={pending}>
				{pending ? 'Checking…' : 'Continue'}
			</button>
		</form>
	);
}
