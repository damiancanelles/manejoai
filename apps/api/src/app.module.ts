import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { ServeStaticModule } from '@nestjs/serve-static';
import { join } from 'path';

import { PrismaModule } from './prisma/prisma.module';
import { AuthModule } from './auth/auth.module';
import { UsersModule } from './users/users.module';
import { BusinessesModule } from './businesses/businesses.module';
import { AccountsModule } from './accounts/accounts.module';
import { PropertiesModule } from './properties/properties.module';
import { ContactsModule } from './contacts/contacts.module';
import { JobsModule } from './jobs/jobs.module';
import { QuotesModule } from './quotes/quotes.module';
import { InvoicesModule } from './invoices/invoices.module';
import { PaymentsModule } from './payments/payments.module';
import { RemindersModule } from './reminders/reminders.module';
import { MailModule } from './mail/mail.module';
import { StorageModule } from './storage/storage.module';
import { TelegramModule } from './telegram/telegram.module';
import { IncomingReportsModule } from './incoming-reports/incoming-reports.module';
import { TimeEntriesModule } from './time-entries/time-entries.module';
import { PlatformModule } from './platform/platform.module';
import { BillingModule } from './billing/billing.module';
import { AssistantModule } from './assistant/assistant.module';
import { MonitoringModule } from './monitoring/monitoring.module';
import { InboundMailModule } from './inbound-mail/inbound-mail.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    // Serves uploaded job photos at /uploads/* when STORAGE_DRIVER=local
    ServeStaticModule.forRoot({
      rootPath: join(process.cwd(), process.env.UPLOADS_DIR ?? 'uploads'),
      serveRoot: '/uploads',
    }),
    PrismaModule,
    StorageModule,
    MailModule,
    MonitoringModule,
    AuthModule,
    UsersModule,
    BusinessesModule,
    AccountsModule,
    PropertiesModule,
    ContactsModule,
    JobsModule,
    QuotesModule,
    PaymentsModule,
    InvoicesModule,
    RemindersModule,
    TelegramModule,
    IncomingReportsModule,
    TimeEntriesModule,
    PlatformModule,
    BillingModule,
    AssistantModule,
    InboundMailModule,
  ],
})
export class AppModule {}
