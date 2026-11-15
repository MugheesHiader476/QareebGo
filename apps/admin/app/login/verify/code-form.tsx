'use client';

import { useActionState } from 'react';
import { buttonClass, FieldError, inputClass } from '@/components/auth-card';
import { verifyCodeAction, type FormState } from '../../actions';

export function CodeForm({ next }: { next: string }) {
	const [state, action, pending] = useActionState<FormState, FormData>(verifyCodeAction, {});
	return (
		<form action={action} className="space-y-4" noValidate>
			<input type="hidden" name="next" value={next} />
			<FieldError message={state.error} />
			<div>
				<label htmlFor="code" className="mb-1.5 block text-sm font-semibold text-ink-strong">
					6-digit code
				</label>
				<input
					id="code"
					name="code"
					inputMode="numeric"
					autoComplete="one-time-code"
					pattern="[0-9]{6}"
					maxLength={6}
					required
					autoFocus
					className={`${inputClass} text-center font-mono text-2xl tracking-[0.5em]`}
					placeholder="••••••"
				/>
			</div>
			<button type="submit" className={buttonClass} disabled={pending}>
				{pending ? 'Checking…' : 'Log in'}
			</button>
		</form>
	);
}
