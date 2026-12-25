"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import toast from "react-hot-toast";
import { useT } from "@/components/providers/LanguageProvider";
import { useSession } from "@/components/providers/SessionProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Modal } from "@/components/ui/Modal";
import { useBranches } from "@/lib/use-branches";
import { formatDateTime } from "@/lib/utils";

type StaffUser = {
  id: string;
  name: string;
  email: string;
  phone: string | null;
  branch_id: string;
  branch_name: string;
  role: "staff";
  is_active: boolean;
  last_login_at: string | null;
  created_at: string;
  updated_at: string;
};

type StaffUsersResponse = {
  users: StaffUser[];
  pagination: {
    page: number;
    page_size: number;
    total_count: number;
    total_pages: number;
  };
};

type ApiSuccess<T> = {
  success: true;
  data: T;
};

type ApiErrorPayload = {
  success: false;
  message?: string;
};

async function fetchStaffUsers(
  search: string,
  includeInactive: boolean,
  page: number,
  pageSize: number,
) {
  const params = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });

  if (search.trim()) params.set("q", search.trim());
  if (includeInactive) params.set("includeInactive", "1");

  const res = await fetch(`/api/users?${params.toString()}`, { cache: "no-store" });
  const payload = (await res.json()) as ApiSuccess<StaffUsersResponse> | ApiErrorPayload;
  if (!res.ok || !payload.success) {
    throw new Error((payload as ApiErrorPayload).message ?? "Failed to load staff users");
  }
  return payload.data;
}

export default function StaffUsersPage() {
  const t = useT();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 25;

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const { user: signedInUser, isAdmin } = useSession();
  const { branches } = useBranches();
  const canPlaceStaff = isAdmin && branches.length > 1;
  const [branchId, setBranchId] = useState(signedInUser.branch_id);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editPhone, setEditPhone] = useState("");
  const [editPassword, setEditPassword] = useState("");
  const [editBranchId, setEditBranchId] = useState("");

  const { data, isLoading, isError } = useQuery({
    queryKey: ["staff-users", search, includeInactive, page, pageSize],
    queryFn: () => fetchStaffUsers(search, includeInactive, page, pageSize),
  });

  const users = data?.users ?? [];
  const pagination = data?.pagination ?? {
    page,
    page_size: pageSize,
    total_count: users.length,
    total_pages: 1,
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      if (!name.trim()) throw new Error("Name is required");
      if (!email.trim()) throw new Error("Email is required");
      if (!password || password.length < 8) throw new Error("Password must be at least 8 characters");

      const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          phone: phone.trim() || null,
          password,
          ...(canPlaceStaff ? { branch_id: branchId } : {}),
        }),
      });

      const payload = (await res.json()) as ApiSuccess<{ user: StaffUser }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to create staff user");
    },
    onSuccess: async () => {
      toast.success(t("Staff user created successfully"));
      setName("");
      setEmail("");
      setPhone("");
      setPassword("");
      setPage(1);
      await queryClient.invalidateQueries({ queryKey: ["staff-users"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const toggleStatusMutation = useMutation({
    mutationFn: async (user: StaffUser) => {
      const res = await fetch(`/api/users/${user.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: !user.is_active }),
      });

      const payload = (await res.json()) as ApiSuccess<{ user: StaffUser }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to update staff status");
    },
    onSuccess: async () => {
      toast.success(t("Staff user status updated"));
      await queryClient.invalidateQueries({ queryKey: ["staff-users"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const editMutation = useMutation({
    mutationFn: async () => {
      if (!editingUserId) throw new Error("No user selected for edit");
      if (!editName.trim()) throw new Error("Name is required");
      if (!editEmail.trim()) throw new Error("Email is required");
      if (editPassword && editPassword.length < 8) throw new Error("Password must be at least 8 characters");

      const res = await fetch(`/api/users/${editingUserId}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: editName.trim(),
          email: editEmail.trim(),
          phone: editPhone.trim() || null,
          ...(editPassword ? { password: editPassword } : {}),
          ...(canPlaceStaff ? { branch_id: editBranchId } : {}),
        }),
      });

      const payload = (await res.json()) as ApiSuccess<{ user: StaffUser }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to update staff user");
    },
    onSuccess: async () => {
      toast.success(t("Staff user updated"));
      closeEditModal();
      await queryClient.invalidateQueries({ queryKey: ["staff-users"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  const deleteMutation = useMutation({
    mutationFn: async (staffUser: StaffUser) => {
      const res = await fetch(`/api/users/${staffUser.id}`, { method: "DELETE" });
      const payload = (await res.json()) as ApiSuccess<{ user: StaffUser }> | ApiErrorPayload;
      if (!res.ok || !payload.success) throw new Error((payload as ApiErrorPayload).message ?? "Failed to delete staff user");
    },
    onSuccess: async () => {
      toast.success(t("Staff user deleted"));
      await queryClient.invalidateQueries({ queryKey: ["staff-users"] });
    },
    onError: (error: Error) => toast.error(t(error.message)),
  });

  function openEditModal(staffUser: StaffUser) {
    setEditingUserId(staffUser.id);
    setEditName(staffUser.name);
    setEditEmail(staffUser.email);
    setEditPhone(staffUser.phone ?? "");
    setEditPassword("");
    setEditBranchId(staffUser.branch_id);
    setIsEditModalOpen(true);
  }

  function closeEditModal() {
    setIsEditModalOpen(false);
    setEditingUserId(null);
  }

  function confirmDeleteUser(staffUser: StaffUser) {
    if (!window.confirm(t("Delete staff user \"{name}\" ({email})?", { name: staffUser.name, email: staffUser.email }))) return;
    deleteMutation.mutate(staffUser);
  }

  return (
    <div className="space-y-6">
      {/* Create User Card */}
      <Card className="p-4 space-y-3">
        <div className="border-b border-slate-100 pb-2 flex items-center gap-2">
          <UserPlus size={15} className="text-slate-500" />
          <h3 className="text-sm font-semibold tracking-tight text-slate-900">
            {t("Add New Staff Member")}
          </h3>
        </div>

        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-12">
          <div className="xl:col-span-3">
            <label htmlFor="users-full-name" className="block text-xs font-medium text-slate-700">{t("Full Name *")}</label>
            <input
              id="users-full-name"
              type="text"
              placeholder={t("e.g. Tanvir Ahmed")}
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="xl:col-span-3">
            <label htmlFor="users-login-email" className="block text-xs font-medium text-slate-700">{t("Login Email *")}</label>
            <input
              id="users-login-email"
              type="email"
              placeholder="tanvir@shop.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="users-phone" className="block text-xs font-medium text-slate-700">{t("Phone")}</label>
            <input
              id="users-phone"
              type="text"
              placeholder="+8801..."
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="xl:col-span-2">
            <label htmlFor="users-password" className="block text-xs font-medium text-slate-700">{t("Password *")}</label>
            <input
              id="users-password"
              type="password"
              placeholder={t("Min 8 characters")}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>

          {canPlaceStaff ? (
            <div className="xl:col-span-3">
              <label htmlFor="users-branch" className="block text-xs font-medium text-slate-700">{t("Branch")}</label>
              <select
                id="users-branch"
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="xl:col-span-2 flex items-end">
            <Button
              onClick={() => createMutation.mutate()}
              disabled={createMutation.isPending || !name || !email || !password}
              isLoading={createMutation.isPending}
              size="sm"
              className="h-9 w-full bg-primary hover:bg-primary-hover text-white font-semibold shadow-xs"
            >
              <Plus size={14} />
              {t("Create Account")}
            </Button>
          </div>
        </div>
      </Card>

      {/* Staff Directory Table */}
      <Card className="overflow-hidden">
        <div className="border-b border-slate-100 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold tracking-tight text-slate-900">
              {t("Staff Directory ({totalCount})", { totalCount: pagination.total_count })}
            </h3>
            <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => {
                  setIncludeInactive(e.target.checked);
                  setPage(1);
                }}
                className="h-4 w-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900"
              />
              {t("Show deactivated accounts")}
            </label>
          </div>

          <div className="relative max-w-sm">
            <Search size={14} className="absolute left-3 top-2.5 text-slate-400" />
            <input
              type="text"
              placeholder={t("Search by name, email, or phone...")}
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              className="h-9 w-full rounded-lg border border-slate-200/90 bg-slate-50/60 pl-8 pr-3 text-xs text-slate-900 focus:border-slate-900 focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="min-w-full text-xs">
            <thead className="bg-slate-50 text-[10px] font-semibold uppercase tracking-wider text-slate-500 border-b border-slate-100">
              <tr>
                <th className="p-3 text-left">{t("Staff Member")}</th>
                <th className="p-3 text-left">{t("Contact")}</th>
                <th className="p-3 text-left">{t("Account Status")}</th>
                <th className="p-3 text-left">{t("Last Active")}</th>
                <th className="p-3 text-right">{t("Actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    {t("Loading directory...")}
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-slate-400">
                    {isError ? t("Could not load the staff. Try again.") : t("No staff accounts match your search.")}
                  </td>
                </tr>
              ) : (
                users.map((user) => (
                  <tr key={user.id} className="hover:bg-slate-50/50 transition-colors">
                    <td className="p-3">
                      <p className="font-semibold text-slate-900">{user.name}</p>
                      <p className="text-[11px] text-slate-400">{user.email}</p>
                      {branches.length > 1 ? (
                        <p className="text-[11px] text-slate-500">{user.branch_name}</p>
                      ) : null}
                    </td>
                    <td className="p-3 font-mono text-slate-600">
                      {user.phone || "-"}
                    </td>
                    <td className="p-3">
                      {user.is_active ? (
                        <Badge variant="success" size="sm" dot>
                          {t("Active")}
                        </Badge>
                      ) : (
                        <Badge variant="slate" size="sm">
                          {t("Suspended")}
                        </Badge>
                      )}
                    </td>
                    <td className="p-3 text-slate-400 tabular-nums">
                      {user.last_login_at ? formatDateTime(user.last_login_at) : t("Never logged in")}
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEditModal(user)}
                          className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 transition-colors"
                          title={t("Edit profile")}
                        >
                          <Pencil size={13} />
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleStatusMutation.mutate(user)}
                          disabled={toggleStatusMutation.isPending}
                          className={`rounded-md px-2 py-1 text-[11px] font-semibold transition-colors ${
                            user.is_active
                              ? "bg-slate-100 text-slate-700 hover:bg-slate-200"
                              : "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                          }`}
                        >
                          {user.is_active ? t("Suspend") : t("Activate")}
                        </button>
                        <button
                          type="button"
                          onClick={() => confirmDeleteUser(user)}
                          disabled={deleteMutation.isPending}
                          className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 transition-colors disabled:opacity-50"
                          title={t("Delete staff")}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination footer */}
        <div className="flex items-center justify-between border-t border-slate-100 p-3 text-xs text-slate-500">
          <span>
            {t("Showing {count} of {totalCount} members", { count: users.length, totalCount: pagination.total_count })}
          </span>
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              aria-label={t("Previous page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.max(p - 1, 1))}
              disabled={page <= 1}
            >
              <ChevronLeft size={12} />
            </Button>
            <span className="px-2 font-mono text-[11px]">
              {page} / {pagination.total_pages}
            </span>
            <Button
              size="xs"
              aria-label={t("Next page")}
              variant="secondary"
              onClick={() => setPage((p) => Math.min(p + 1, pagination.total_pages))}
              disabled={page >= pagination.total_pages}
            >
              <ChevronRight size={12} />
            </Button>
          </div>
        </div>
      </Card>

      {/* Edit User Modal */}
      <Modal
        isOpen={isEditModalOpen}
        onClose={closeEditModal}
        title={t("Edit Staff Member")}
        maxWidth="md"
      >
        <div className="p-5 space-y-4">
          <div>
            <label htmlFor="users-full-name-2" className="block text-xs font-medium text-slate-700">{t("Full Name *")}</label>
            <input
              id="users-full-name-2"
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="users-email-address" className="block text-xs font-medium text-slate-700">{t("Email Address *")}</label>
            <input
              id="users-email-address"
              type="email"
              value={editEmail}
              onChange={(e) => setEditEmail(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="users-phone-2" className="block text-xs font-medium text-slate-700">{t("Phone")}</label>
            <input
              id="users-phone-2"
              type="text"
              value={editPhone}
              onChange={(e) => setEditPhone(e.target.value)}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
          </div>

          {canPlaceStaff ? (
            <div>
              <label htmlFor="users-branch-2" className="block text-xs font-medium text-slate-700">{t("Branch")}</label>
              <select
                id="users-branch-2"
                value={editBranchId}
                onChange={(e) => setEditBranchId(e.target.value)}
                className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-2.5 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
              >
                {branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>
                    {branch.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div>
            <label htmlFor="users-new-password" className="block text-xs font-medium text-slate-700">{t("New Password")}</label>
            <input
              id="users-new-password"
              type="password"
              autoComplete="new-password"
              value={editPassword}
              onChange={(e) => setEditPassword(e.target.value)}
              placeholder={t("Leave empty to keep the current one")}
              className="mt-1 h-9 w-full rounded-lg border border-slate-300 px-3 text-xs text-slate-900 focus:border-slate-900 focus:outline-none"
            />
            <p className="mt-1 text-[11px] text-slate-500">
              {t("A new password signs this person out everywhere.")}
            </p>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button variant="secondary" size="sm" onClick={closeEditModal}>
              {t("Cancel")}
            </Button>
            <Button
              onClick={() => editMutation.mutate()}
              disabled={editMutation.isPending}
              isLoading={editMutation.isPending}
              size="sm"
              className="bg-primary hover:bg-primary-hover text-white font-semibold"
            >
              {t("Save Profile")}
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}

