/**
 * Validation + API docs from the SAME Zod schemas the apps use (packages/shared contracts).
 *
 *   @Post('login')
 *   @ApiContract({ summary: 'Log in', body: loginBody, response: authResponse })
 *   login(@ZBody(loginBody) body: LoginBody) { … }
 *
 * `ZBody/ZQuery/ZParam` validate (unknown fields are rejected by `.strict()` schemas) and the
 * `ApiContract` decorator writes the OpenAPI description from the schemas. NestJS 12 is not yet
 * supported by nestjs-zod, so this small layer replaces it.
 */
import { applyDecorators, Body, type PipeTransform, Param, Query } from '@nestjs/common';
import {
	ApiBody,
	ApiOkResponse,
	ApiOperation,
	ApiParam,
	ApiQuery,
	ApiResponse,
	ApiTags,
} from '@nestjs/swagger';
import { z } from 'zod';
import { AppError } from './app-error.js';

/** True if any string in the input holds a NUL character, which PostgreSQL text cannot store. */
function hasNul(value: unknown, depth = 0): boolean {
	if (typeof value === 'string') return value.includes('\u0000');
	if (depth > 20 || value === null || typeof value !== 'object') return false;
	return Object.entries(value).some(([k, v]) => k.includes('\u0000') || hasNul(v, depth + 1));
}

export class ZodPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
	constructor(private readonly schema: T) {}

	transform(value: unknown): z.output<T> {
		// A NUL byte would reach the database and fail there as a 500 (T-07): refuse it as bad input.
		if (hasNul(value))
			throw AppError.badRequest('VALIDATION_FAILED', 'Some fields are missing or invalid.');
		// Throws ZodError → AllExceptionsFilter → 400 VALIDATION_FAILED.
		return this.schema.parse(value);
	}
}

export const ZBody = <T extends z.ZodType>(schema: T) => Body(new ZodPipe(schema));
export const ZQuery = <T extends z.ZodType>(schema: T) => Query(new ZodPipe(schema));
export const ZParam = <T extends z.ZodType>(name: string, schema: T) =>
	Param(name, new ZodPipe(schema));

/** JSON Schema for docs. `io: 'input'` describes what the client sends. */
export function toOpenApi(
	schema: z.ZodType,
	io: 'input' | 'output' = 'input',
): Record<string, unknown> {
	const json = z.toJSONSchema(schema, {
		io,
		unrepresentable: 'any',
		target: 'openapi-3.0',
	}) as Record<string, unknown>;
	delete json.$schema;
	return json;
}

export type ApiContractOptions = {
	summary: string;
	tags?: string[];
	body?: z.ZodType;
	query?: z.ZodObject;
	params?: Record<string, string>;
	response?: z.ZodType;
	status?: number;
	/** Extra documented error codes, e.g. { 429: 'Too many codes requested' }. */
	errors?: Record<number, string>;
};

export function ApiContract(options: ApiContractOptions) {
	const decorators: (MethodDecorator & ClassDecorator)[] = [
		ApiOperation({ summary: options.summary }) as MethodDecorator & ClassDecorator,
	];
	if (options.tags) decorators.push(ApiTags(...options.tags) as MethodDecorator & ClassDecorator);
	if (options.body) {
		decorators.push(
			ApiBody({ schema: toOpenApi(options.body) }) as MethodDecorator & ClassDecorator,
		);
	}
	if (options.query) {
		for (const [name, field] of Object.entries(options.query.shape)) {
			decorators.push(
				ApiQuery({
					name,
					required: !(field as z.ZodType).safeParse(undefined).success,
					schema: toOpenApi(field as z.ZodType),
				}) as MethodDecorator & ClassDecorator,
			);
		}
	}
	for (const [name, description] of Object.entries(options.params ?? {})) {
		decorators.push(ApiParam({ name, description }) as MethodDecorator & ClassDecorator);
	}
	if (options.response) {
		decorators.push(
			(options.status && options.status !== 200
				? ApiResponse({ status: options.status, schema: toOpenApi(options.response, 'output') })
				: ApiOkResponse({ schema: toOpenApi(options.response, 'output') })) as MethodDecorator &
				ClassDecorator,
		);
	}
	for (const [status, description] of Object.entries(options.errors ?? {})) {
		decorators.push(
			ApiResponse({ status: Number(status), description }) as MethodDecorator & ClassDecorator,
		);
	}
	return applyDecorators(...decorators);
}
