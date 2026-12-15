/**
 * Feature modules loaded by BOTH the API and the worker, so event/timer handlers registered in
 * a module's onModuleInit are available in the worker. Add new feature modules here.
 */
import { AdminModule } from './admin/admin.module.js';
import { AlertsModule } from './alerts/alerts.module.js';
import { AuthModule } from './auth/auth.module.js';
import { BrowseModule } from './browse/browse.module.js';
import { CatalogModule } from './catalog/catalog.module.js';
import { ChatModule } from './chat/chat.module.js';
import { DeliveryModule } from './delivery/delivery.module.js';
import { MoneyModule } from './money/money.module.js';
import { FilesModule } from './files/files.module.js';
import { GeoModule } from './geo/geo.module.js';
import { HealthModule } from './health/health.controller.js';
import { KpiModule } from './kpi/kpi.module.js';
import { NotificationsModule } from './notifications/notifications.module.js';
import { OrdersModule } from './orders/orders.module.js';
import { ProductsModule } from './products/products.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { ShopsModule } from './shops/shops.module.js';

export const FEATURE_MODULES = [
	RealtimeModule,
	HealthModule,
	AuthModule,
	FilesModule,
	AdminModule,
	AlertsModule,
	GeoModule,
	CatalogModule,
	ShopsModule,
	ProductsModule,
	BrowseModule,
	OrdersModule,
	NotificationsModule,
	DeliveryModule,
	MoneyModule,
	ChatModule,
	KpiModule,
];
