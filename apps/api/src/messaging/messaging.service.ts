import { Global, Injectable, Logger, Module } from "@nestjs/common";

export interface Message {
  to: string;
  text: string;
}

export interface EmailMessage {
  to: string;
  subject: string;
  text: string;
}

/**
 * Sends SMS and WhatsApp through Termii and email through Resend when their keys are set
 * (TERMII_API_KEY, RESEND_API_KEY). Without keys, messages are written to the API log,
 * which is how sign-in codes reach a developer's terminal.
 */
@Injectable()
export class MessagingService {
  private readonly logger = new Logger("Messaging");
  private readonly termiiKey = process.env.TERMII_API_KEY?.trim() || null;
  private readonly termiiSender = process.env.TERMII_SENDER_ID?.trim() || "SidiSons";
  private readonly termiiBase = (process.env.TERMII_BASE_URL?.trim() || "https://api.ng.termii.com").replace(/\/$/, "");
  private readonly resendKey = process.env.RESEND_API_KEY?.trim() || null;
  private readonly emailFrom = process.env.EMAIL_FROM?.trim() || "Sidi and Sons <orders@sidiandsons.example>";

  get smsEnabled(): boolean {
    return this.termiiKey !== null;
  }

  async sms(message: Message): Promise<void> {
    if (!this.termiiKey) return this.logOnly("SMS", message.to, message.text);
    await this.termii(message, "dnd");
  }

  async whatsapp(message: Message): Promise<void> {
    if (!this.termiiKey) return this.logOnly("WhatsApp", message.to, message.text);
    await this.termii(message, "whatsapp");
  }

  async email(message: EmailMessage): Promise<void> {
    if (!this.resendKey) return this.logOnly("Email", message.to, `${message.subject}\n${message.text}`);
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${this.resendKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: this.emailFrom, to: [message.to], subject: message.subject, text: message.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Resend HTTP ${response.status}: ${await response.text()}`);
  }

  private async termii(message: Message, channel: "dnd" | "whatsapp"): Promise<void> {
    const response = await fetch(`${this.termiiBase}/api/sms/send`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: this.termiiKey,
        to: message.to.replace(/^\+/, ""),
        from: this.termiiSender,
        sms: message.text,
        type: "plain",
        channel,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error(`Termii HTTP ${response.status}: ${await response.text()}`);
  }

  private logOnly(channel: string, to: string, text: string) {
    this.logger.log(`[${channel} to ${to}] ${text}`);
  }
}

@Global()
@Module({ providers: [MessagingService], exports: [MessagingService] })
export class MessagingModule {}
