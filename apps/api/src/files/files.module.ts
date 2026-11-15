import { Controller, Get, HttpCode, Module, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { fileView, uploadUrlBody, uploadUrlResponse, type UploadUrlBody } from '@qareebgo/shared';
import { z } from 'zod';
import type { AuthUser } from '../auth/auth-context.js';
import { CurrentUser } from '../auth/decorators.js';
import { ApiContract, ZBody, ZParam } from '../common/zod.js';
import { FilesService } from './files.service.js';
import { StorageModule } from './storage.service.js';

@ApiTags('files')
@ApiBearerAuth()
@Controller('files')
export class FilesController {
	constructor(private readonly files: FilesService) {}

	@Post('upload-url')
	@HttpCode(200)
	@ApiContract({
		summary: 'Get a 5-minute link to upload one photo directly to storage',
		body: uploadUrlBody,
		response: uploadUrlResponse,
	})
	uploadUrl(@CurrentUser() user: AuthUser, @ZBody(uploadUrlBody) body: UploadUrlBody) {
		return this.files.createUpload(user, body);
	}

	@Post(':id/complete')
	@HttpCode(202)
	@ApiContract({
		summary: 'Tell the server the upload finished; it is checked and cleaned in the background',
		params: { id: 'File id' },
		response: fileView,
		status: 202,
	})
	complete(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		return this.files.complete(user, id);
	}

	@Get(':id')
	@ApiContract({
		summary: 'Status and view link of my photo',
		params: { id: 'File id' },
		response: fileView,
	})
	view(@CurrentUser() user: AuthUser, @ZParam('id', z.uuid()) id: string) {
		return this.files.view(user, id);
	}
}

@Module({
	imports: [StorageModule],
	controllers: [FilesController],
	providers: [FilesService],
	exports: [FilesService],
})
export class FilesModule {}
