import { Module } from '@nestjs/common';
import { InboundMailController } from './inbound-mail.controller';
import { InboundMailService } from './inbound-mail.service';

@Module({
  controllers: [InboundMailController],
  providers: [InboundMailService],
})
export class InboundMailModule {}
