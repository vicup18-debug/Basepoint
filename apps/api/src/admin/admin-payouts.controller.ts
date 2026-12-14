import { Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import { ZodPipe } from "../common/validation";
import { PayoutsService, payoutListQuery } from "../payments/payouts.service";
import { VendorService } from "../vendor/vendor.service";
import { MainAdminGuard, Staff, StaffGuard, type StaffContext } from "./staff";

/** Money owed to shops and what has been sent. Main admin only. */
@Controller("admin/payouts")
@UseGuards(StaffGuard, MainAdminGuard)
export class AdminPayoutsController {
  constructor(
    private readonly payouts: PayoutsService,
    private readonly vendors: VendorService,
  ) {}

  /** Every payout, newest first, with what the platform owes its shops in total. */
  @Get()
  async list(@Query(new ZodPipe(payoutListQuery)) query: z.infer<typeof payoutListQuery>) {
    return { ...(await this.payouts.list(query)), liabilities: await this.payouts.liabilities() };
  }

  /** One shop's balances, recent ledger and payouts. */
  @Get("vendors/:id")
  async vendor(@Param("id", ParseUUIDPipe) id: string) {
    await this.vendors.load(id);
    const [overview, entries, payouts] = await Promise.all([
      this.payouts.overview(id),
      this.payouts.entries(id, 1),
      this.payouts.list({ page: 1 }, id, true),
    ]);
    return { overview, entries, payouts: payouts.items };
  }

  /** Pays a shop its available balance now (instead of waiting for the shop to ask). */
  @Post("vendors/:id")
  @HttpCode(201)
  async payNow(@Staff() staff: StaffContext, @Param("id", ParseUUIDPipe) id: string) {
    await this.vendors.load(id);
    const payout = await this.payouts.request(id, staff.user.id);
    return { status: payout.status, overview: await this.payouts.overview(id) };
  }
}
