f// @ts-nocheck
import { useState } from "react";
import useSWR, { mutate } from "swr";
import { Loader2 } from "lucide-react";
import toast from "react-hot-toast";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";

function PlatformAdminsPage() {
  const [email, setEmail] = useState("");
  const [role, setRole] = useState("editor");
  const [submitting, setSubmitting] = useState(false);

  const { data, isLoading } = useSWR("platform-admins", () =>
    apiClient.listPlatformAdmins(),
  );

  const admins = data?.results || data || [];

  const handleGrant = async () => {
    if (!email.trim()) {
      toast.error("Email is required");
      return;
    }
    setSubmitting(true);
    try {
      await apiClient.grantPlatformAdmin({ email: email.trim(), role });
      toast.success("Access granted");
      setEmail("");
      await mutate("platform-admins");
    } catch (e) {
      toast.error(e?.message || "Failed to grant access");
    } finally {
      setSubmitting(false);
    }
  };

  const handleRevoke = async (id) => {
    if (!confirm("Revoke platform portal access for this user?")) return;
    try {
      await apiClient.revokePlatformAdmin(id);
      toast.success("Access revoked");
      await mutate("platform-admins");
    } catch (e) {
      toast.error(e?.message || "Failed to revoke");
    }
  };

  return (
    <PlatformLayout title="Portal admins">
      <p className="mb-6 text-sm text-gray-600">
        Grant portal access to existing user accounts. This does not grant Django
        admin or database access — only the in-app platform portal.
      </p>

      <div className="mb-8 rounded-lg border border-gray-200 bg-white p-4">
        <h2 className="mb-3 text-sm font-semibold text-gray-900">Grant access</h2>
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-[240px] flex-1">
            <Label>User email</Label>
            <Input
              type="email"
              placeholder="team@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="w-[140px]">
            <Label>Role</Label>
            <Select value={role} onValueChange={setRole}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="viewer">Viewer</SelectItem>
                <SelectItem value="editor">Editor</SelectItem>
                <SelectItem value="admin">Admin</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <Button onClick={handleGrant} disabled={submitting}>
            {submitting ? "Granting..." : "Grant access"}
          </Button>
        </div>
      </div>

      <div className="rounded-lg border border-gray-200 bg-white">
        {isLoading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>User</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Granted</TableHead>
                <TableHead className="w-[100px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {admins.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={4} className="py-10 text-center text-gray-500">
                    No portal admins yet.
                  </TableCell>
                </TableRow>
              ) : (
                admins.map((admin) => (
                  <TableRow key={admin.id}>
                    <TableCell>
                      <div className="font-medium">{admin.name || admin.email}</div>
                      <div className="text-xs text-gray-500">{admin.email}</div>
                    </TableCell>
                    <TableCell>
                      <Badge variant="secondary">{admin.role}</Badge>
                    </TableCell>
                    <TableCell className="text-sm text-gray-500">
                      {admin.granted_at
                        ? new Date(admin.granted_at).toLocaleDateString()
                        : "—"}
                    </TableCell>
                    <TableCell>
                      {admin.is_active !== false && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-600"
                          onClick={() => handleRevoke(admin.id)}
                        >
                          Revoke
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </div>
    </PlatformLayout>
  );
}

export default function PlatformAdminsPageWrapper() {
  return (
    <PlatformRouteGuard>
      <PlatformAdminsPage />
    </PlatformRouteGuard>
  );
}

PlatformAdminsPageWrapper.getLayout = function getLayout(page) {
  return page;
};
