"use client";

import { useState } from "react";
import { Check, MoreHorizontal, Plus, X } from "lucide-react";
import type { BranchInput, SettingsDto, StaffRole } from "@sidi/shared";
import { Badge, Button, Drawer, SelectField, TextField, Toggle } from "@sidi/ui";
import { api } from "@/lib/api";
import { Popover } from "@/components/Shell";
import { Avatar, ErrorNote, Modal, Overline, ToggleRow } from "@/components/ui";
import { Section, TIMES } from "./shared";
import styles from "./settings.module.css";

type Branch = SettingsDto["branches"][number];
type Staff = SettingsDto["staff"][number];

export function BranchesTab({
  data,
  reload,
  canEdit,
}: {
  data: SettingsDto;
  reload: () => Promise<void>;
  canEdit: boolean;
}) {
  const [branch, setBranch] = useState<Branch | "new" | null>(null);
  const [staff, setStaff] = useState<Staff | "new" | null>(null);
  const [menu, setMenu] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const act = async (work: () => Promise<unknown>, done?: string) => {
    setError(null);
    setMenu(null);
    try {
      await work();
      if (done) setNotice(done);
      await reload();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
    }
  };

  return (
    <>
      {error && <ErrorNote>{error}</ErrorNote>}
      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}
      <Section
        title="Branches"
        detail="Orders go to the branch nearest the shopper."
        action={
          canEdit && (
            <Button
              variant="tonal"
              size="medium"
              icon={<Plus aria-hidden strokeWidth={2} />}
              onClick={() => setBranch("new")}
            >
              Add branch
            </Button>
          )
        }
      >
        <table className={styles.list}>
          <thead>
            <tr>
              <th>Branch</th>
              <th>Services</th>
              <th>Hours</th>
              <th>Manager</th>
              <th>Online</th>
            </tr>
          </thead>
          <tbody>
            {data.branches.map((b) => (
              <tr key={b.id}>
                <td>
                  <button
                    type="button"
                    className={styles.rowLink}
                    onClick={() => canEdit && setBranch(b)}
                    disabled={!canEdit}
                  >
                    <strong>{b.name}</strong>
                    <span>{b.city}</span>
                  </button>
                </td>
                <td>
                  <Badge tone={b.delivers ? "success" : "neutral"}>{b.servicesLabel}</Badge>
                </td>
                <td>{b.hoursLabel}</td>
                <td>{b.manager ?? <span className={styles.fine}>No manager yet</span>}</td>
                <td>
                  <Toggle
                    label={`${b.name} online`}
                    checked={b.online}
                    disabled={!canEdit}
                    onChange={(event) => void act(() => api.updateBranch(b.id, { online: event.target.checked }))}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section
        title="Staff and access"
        detail="The General Manager is the main admin. Branch managers are sub-admins for their own branch."
        action={
          canEdit && (
            <Button
              variant="tonal"
              size="medium"
              icon={<Plus aria-hidden strokeWidth={2} />}
              onClick={() => setStaff("new")}
            >
              Invite staff
            </Button>
          )
        }
      >
        <table className={styles.list}>
          <thead>
            <tr>
              <th>Name</th>
              <th>Role</th>
              <th>Access</th>
              <th>Last active</th>
              <th>
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.staff.map((s) => (
              <tr key={s.id}>
                <td>
                  <span className={styles.person}>
                    <Avatar name={s.name} />
                    <span>
                      <strong>{s.name}</strong>
                      <small>{s.email}</small>
                    </span>
                  </span>
                </td>
                <td>
                  <Badge tone={s.role === "super_admin" ? "brand" : "neutral"}>{s.roleLabel}</Badge>
                </td>
                <td>{s.access}</td>
                <td className={styles.fine}>{s.lastActive}</td>
                <td>
                  {canEdit && (
                    <Popover open={menu === s.id} onClose={() => setMenu(null)}>
                      <button
                        type="button"
                        className={styles.more}
                        aria-label={`More for ${s.name}`}
                        aria-expanded={menu === s.id}
                        onClick={() => setMenu(menu === s.id ? null : s.id)}
                      >
                        <MoreHorizontal aria-hidden strokeWidth={2} />
                      </button>
                      {menu === s.id && (
                        <ul className={styles.rowMenu} role="menu">
                          {!s.pending && (
                            <li>
                              <button type="button" role="menuitem" onClick={() => (setMenu(null), setStaff(s))}>
                                Change role or branch
                              </button>
                            </li>
                          )}
                          {s.pending && (
                            <li>
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() =>
                                  void act(() => api.resendInvite(s.id), `Invite sent again to ${s.email}.`)
                                }
                              >
                                Resend invite
                              </button>
                            </li>
                          )}
                          <li>
                            <button
                              type="button"
                              role="menuitem"
                              className={styles.danger}
                              onClick={() => void act(() => api.removeStaff(s.id), `${s.name} no longer has access.`)}
                            >
                              {s.pending ? "Cancel invite" : "Remove access"}
                            </button>
                          </li>
                        </ul>
                      )}
                    </Popover>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>

      <Section title="What each role can do">
        <div className={styles.roles}>
          <div className={styles.role}>
            <strong>Main admin (General Manager)</strong>
            <ul>
              {[
                "Every branch and the whole dashboard",
                "Settings, delivery fees and hours",
                "Promotions and categories",
                "Invite and remove staff",
              ].map((line) => (
                <li key={line}>
                  <Check aria-hidden strokeWidth={2.5} className={styles.yes} />
                  {line}
                </li>
              ))}
            </ul>
          </div>
          <div className={styles.role}>
            <strong>Branch manager (sub-admin)</strong>
            <ul>
              {[
                "Orders, packing and riders for their branch",
                "Stock and alerts for their branch",
                "Product photos and descriptions",
              ].map((line) => (
                <li key={line}>
                  <Check aria-hidden strokeWidth={2.5} className={styles.yes} />
                  {line}
                </li>
              ))}
              <li>
                <X aria-hidden strokeWidth={2.5} className={styles.no} />
                Cannot change settings or staff
              </li>
            </ul>
          </div>
        </div>
      </Section>

      {branch && (
        <BranchDrawer
          branch={branch === "new" ? null : branch}
          ownHours={!data.settings.hours.sameForAll}
          managers={data.staff.filter((s) => s.role === "store_admin" && !s.pending)}
          onClose={() => setBranch(null)}
          onSaved={async (message) => {
            setBranch(null);
            setNotice(message);
            await reload();
          }}
        />
      )}
      {staff && (
        <StaffDialog
          staff={staff === "new" ? null : staff}
          branches={data.branches}
          onClose={() => setStaff(null)}
          onSaved={async (message) => {
            setStaff(null);
            setNotice(message);
            await reload();
          }}
        />
      )}
    </>
  );
}

function BranchDrawer({
  branch,
  ownHours,
  managers,
  onClose,
  onSaved,
}: {
  branch: Branch | null;
  ownHours: boolean;
  managers: Staff[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const start = branch?.edit;
  const [form, setForm] = useState<BranchInput & { opensAt: string; closesAt: string }>({
    name: start?.name ?? "",
    address: start?.address ?? "",
    area: start?.area ?? "",
    city: start?.city ?? "Kaduna",
    phone: start?.phone ?? "",
    offersDelivery: start?.offersDelivery ?? true,
    offersPickup: start?.offersPickup ?? true,
    latitude: start?.latitude ?? null,
    longitude: start?.longitude ?? null,
    opensAt: start?.opensAt ?? "08:00",
    closesAt: start?.closesAt ?? "20:00",
  });
  const [managerId, setManagerId] = useState(branch?.managerId ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (patch: Partial<typeof form>) => setForm((current) => ({ ...current, ...patch }));
  const coord = (value: number | null) => (value === null ? "" : String(value));

  const save = async () => {
    setBusy(true);
    setError(null);
    const input = { ...form, area: form.area || null, phone: form.phone || null };
    try {
      if (branch) await api.updateBranch(branch.id, { ...input, managerId: managerId || null });
      else await api.addBranch(input);
      onSaved(branch ? `${form.name} updated.` : `${form.name} added. Switch it online when it's ready.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "We couldn't save the branch.");
      setBusy(false);
    }
  };

  return (
    <Drawer
      title={branch ? "Edit branch" : "Add branch"}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="brand"
            onClick={save}
            disabled={busy || form.name.trim().length < 2 || form.address.trim().length < 3}
          >
            {busy ? "Saving…" : branch ? "Save changes" : "Add branch"}
          </Button>
        </>
      }
    >
      <TextField
        label="Branch name"
        placeholder="Malali"
        value={form.name}
        onChange={(e) => set({ name: e.target.value })}
        helper="What staff call it. Shoppers see the area and city too."
      />
      <TextField label="Street address" value={form.address} onChange={(e) => set({ address: e.target.value })} />
      <div className={styles.row2}>
        <TextField
          label="Area"
          placeholder="Malali"
          value={form.area ?? ""}
          onChange={(e) => set({ area: e.target.value })}
        />
        <TextField label="City" value={form.city} onChange={(e) => set({ city: e.target.value })} />
      </div>
      <TextField
        label="Branch phone (optional)"
        value={form.phone ?? ""}
        onChange={(e) => set({ phone: e.target.value })}
        helper="Riders call this number when they arrive."
      />
      <div className={styles.row2}>
        <TextField
          label="Latitude"
          inputMode="decimal"
          value={coord(form.latitude)}
          onChange={(e) => set({ latitude: e.target.value ? Number(e.target.value) : null })}
        />
        <TextField
          label="Longitude"
          inputMode="decimal"
          value={coord(form.longitude)}
          onChange={(e) => set({ longitude: e.target.value ? Number(e.target.value) : null })}
        />
      </div>
      <p className={styles.fine}>
        From Google Maps: right-click the branch and copy the numbers. Delivery distances are measured from here.
      </p>
      <ToggleRow
        title="Delivery"
        detail="Riders deliver from this branch."
        checked={form.offersDelivery}
        onChange={(offersDelivery) => set({ offersDelivery })}
      />
      <ToggleRow
        title="Pickup"
        detail="Shoppers can collect orders here."
        checked={form.offersPickup}
        onChange={(offersPickup) => set({ offersPickup })}
      />
      {ownHours && (
        <div className={styles.row2}>
          <SelectField
            label="Opens"
            value={form.opensAt}
            onChange={(e) => set({ opensAt: e.target.value })}
            options={TIMES}
          />
          <SelectField
            label="Closes"
            value={form.closesAt}
            onChange={(e) => set({ closesAt: e.target.value })}
            options={TIMES}
          />
        </div>
      )}
      {branch && (
        <SelectField
          label="Manager"
          value={managerId}
          onChange={(e) => setManagerId(e.target.value)}
          options={[{ value: "", label: "No manager" }, ...managers.map((m) => ({ value: m.id, label: m.name }))]}
        />
      )}
      {error && <ErrorNote>{error}</ErrorNote>}
    </Drawer>
  );
}

function StaffDialog({
  staff,
  branches,
  onClose,
  onSaved,
}: {
  staff: Staff | null;
  branches: Branch[];
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [fullName, setFullName] = useState(staff?.name ?? "");
  const [email, setEmail] = useState(staff?.email ?? "");
  const [role, setRole] = useState<StaffRole>(staff?.role ?? "store_admin");
  const [branchId, setBranchId] = useState(
    branches.find((b) => staff?.access.startsWith(b.name))?.id ?? branches[0]?.id ?? "",
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const first = fullName.trim().split(" ")[0] || "They";
  const branchName = branches.find((b) => b.id === branchId)?.name ?? "their branch";
  const can =
    role === "super_admin"
      ? [
          "See every branch and the whole dashboard",
          "Change settings, delivery fees and hours",
          "Invite and remove staff",
        ]
      : [
          `Manage orders, packing and riders at ${branchName}`,
          `See and set stock alerts for ${branchName}`,
          "Edit product photos and descriptions",
        ];

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      if (staff) {
        await api.updateStaff(staff.id, { role, branchId: role === "store_admin" ? branchId : null });
        onSaved(`${staff.name} updated.`);
      } else {
        await api.inviteStaff({
          fullName: fullName.trim(),
          email: email.trim(),
          role,
          branchId: role === "store_admin" ? branchId : null,
        });
        onSaved(`Invite sent to ${email.trim()}.`);
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "That didn't work.");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={staff ? `Change ${staff.name}'s access` : "Invite staff"}
      description={staff ? undefined : "They get an email to set their password. Only the main admin can invite staff."}
      onClose={onClose}
    >
      {!staff && (
        <>
          <TextField label="Full name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <TextField label="Work email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </>
      )}
      <div className={styles.row2}>
        <SelectField
          label="Role"
          value={role}
          onChange={(e) => setRole(e.target.value as StaffRole)}
          options={[
            { value: "store_admin", label: "Branch manager" },
            { value: "super_admin", label: "Main admin" },
          ]}
        />
        {role === "store_admin" && (
          <SelectField
            label="Branch"
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            options={branches.map((b) => ({ value: b.id, label: b.name }))}
          />
        )}
      </div>
      <div className={styles.access}>
        <Overline>{first} will be able to</Overline>
        <ul>
          {can.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
      {error && <ErrorNote>{error}</ErrorNote>}
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button
          variant="brand"
          onClick={submit}
          disabled={busy || (!staff && (fullName.trim().length < 2 || !email.includes("@")))}
        >
          {busy ? "Saving…" : staff ? "Save" : "Send invite"}
        </Button>
      </div>
    </Modal>
  );
}
