import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { z } from "zod";
import type { DashboardDto } from "@sidi/shared";
import { ZodPipe } from "../common/validation";
import { AdminDashboardService } from "./admin-dashboard.service";
import { Staff, StaffGuard, type StaffContext } from "./staff";

const query = z.object({ range: z.enum(["today", "7d", "30d"]).default("today"), branch: z.string().optional() });

@Controller("admin/dashboard")
@UseGuards(StaffGuard)
export class AdminDashboardController {
  constructor(private readonly dashboard: AdminDashboardService) {}

  @Get()
  get(@Staff() staff: StaffContext, @Query(new ZodPipe(query)) q: z.infer<typeof query>): Promise<DashboardDto> {
    return this.dashboard.dashboard(staff, q);
  }
}
