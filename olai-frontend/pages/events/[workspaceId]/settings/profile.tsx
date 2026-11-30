import {
  useState,
  useEffect,
  useRef,
  type FormEvent,
  type ChangeEvent,
  type ReactElement,
} from "react";
import SettingsLayout from "@/components/settings/settings-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Camera, Info, Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import { PhoneCountryCodeSelect } from "@/components/ui/phone-country-code-select";
import { TimezoneSelect } from "@/components/ui/timezone-select";
import {
  DEFAULT_PHONE_COUNTRY_ISO,
  getDialCodeForIso,
  parsePhoneForForm,
  combinePhoneForApiFromIso,
} from "@/lib/phoneDialCodes";
import {
  PHONE_RULES,
  validatePhoneNumber,
} from "@/components/business-cards/validation";
import { DEFAULT_TIMEZONE } from "@/lib/timezoneOptions";
import { getPlanSegmentFromMe } from "@/lib/authConfig";

type ProfileForm = {
  first_name: string;
  last_name: string;
  email: string;
  phoneCountryIso: string;
  phoneNational: string;
  timezone: string;
  bio: string;
};

const EMPTY_FORM: ProfileForm = {
  first_name: "",
  last_name: "",
  email: "",
  phoneCountryIso: DEFAULT_PHONE_COUNTRY_ISO,
  phoneNational: "",
  timezone: DEFAULT_TIMEZONE,
  bio: "",
};

const WEEK_START_OPTIONS = [
  { value: "monday", label: "Monday" },
  { value: "sunday", label: "Sunday" },
  { value: "saturday", label: "Saturday" },
];

const WEEK_START_STORAGE_KEY = "profile-week-starts-on";

function splitFullName(fullName: string): { first: string; last: string } {
  const t = (fullName || "").trim();
  if (!t) return { first: "", last: "" };
  const parts = t.split(/\s+/);
  if (parts.length === 1) return { first: parts[0], last: "" };
  return { first: parts[0], last: parts.slice(1).join(" ") };
}

function profileFromApiResponse(data: unknown): ProfileForm | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const user = (d.user ?? d) as Record<string, unknown> | null;
  if (!user || typeof user !== "object") return null;

  const email = typeof user.email === "string" ? user.email : "";
  const phoneRaw =
    user.phone === null || user.phone === undefined ? "" : String(user.phone);
  const { iso2, national } = parsePhoneForForm(phoneRaw);
  const bio = typeof user.bio === "string" ? user.bio : "";
  const timezone =
    typeof user.timezone === "string" && user.timezone
      ? user.timezone
      : DEFAULT_TIMEZONE;

  let first = typeof user.first_name === "string" ? user.first_name.trim() : "";
  let last = typeof user.last_name === "string" ? user.last_name.trim() : "";
  if (!first && !last && typeof user.name === "string" && user.name.trim()) {
    const sp = splitFullName(user.name);
    first = sp.first;
    last = sp.last;
  }

  return {
    first_name: first,
    last_name: last,
    email,
    phoneCountryIso: iso2,
    phoneNational: national,
    timezone,
    bio,
  };
}

function FieldLabel({
  htmlFor,
  children,
}: {
  htmlFor?: string;
  children: React.ReactNode;
}) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
    </Label>
  );
}

function ProfilePictureBlock({
  avatarUrl,
  initial,
  disabled,
  onFileSelect,
  olaiCopy = false,
}: {
  avatarUrl: string;
  initial: string;
  disabled?: boolean;
  onFileSelect: (file: File) => void;
  olaiCopy?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!["image/png", "image/jpeg", "image/gif", "image/webp"].includes(file.type)) {
      toast.error("Please upload a PNG, JPEG, or GIF");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error("Image must be under 10MB");
      return;
    }
    onFileSelect(file);
    e.target.value = "";
  };

  return (
    <div className="flex items-start gap-5">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-blue-600">
        {avatarUrl ? (
          <img src={avatarUrl} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="text-xl font-semibold text-white">{initial}</span>
        )}
      </div>
      <div className="min-w-0 pt-0.5">
        <p className="text-sm font-semibold text-gray-900">Profile picture</p>
        <p className="mt-1 text-sm text-gray-500">
          {olaiCopy
            ? "PNG, JPG or GIF, up to 10MB"
            : "We only support PNGs, JPEGs and GIFs under 10MB"}
        </p>
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          className="hidden"
          disabled={disabled}
          onChange={handleChange}
        />
        <Button
          type="button"
          disabled={disabled}
          onClick={() => inputRef.current?.click()}
          className="mt-3 h-9 gap-2 rounded-lg bg-violet-600 px-4 text-sm font-medium text-white hover:bg-violet-700"
        >
          <Camera className="h-4 w-4" aria-hidden />
          {olaiCopy ? "Upload photo" : "Upload image"}
        </Button>
      </div>
    </div>
  );
}

export default function ProfilePage() {
  const [formData, setFormData] = useState<ProfileForm>({ ...EMPTY_FORM });
  const [originalFormData, setOriginalFormData] = useState<ProfileForm>({
    ...EMPTY_FORM,
  });
  const [weekStartsOn, setWeekStartsOn] = useState("monday");
  const [saving, setSaving] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [profilePictureFile, setProfilePictureFile] = useState<File | null>(
    null,
  );
  const [profilePicturePreview, setProfilePicturePreview] = useState("");
  const [removeProfilePicture, setRemoveProfilePicture] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const didHydrateFromApi = useRef(false);

  const {
    data: userData,
    error,
    isLoading,
    mutate,
  } = useSWR("user-profile", () => apiClient.getMe());

  const phoneRule =
    PHONE_RULES[getDialCodeForIso(formData.phoneCountryIso)] ?? {
      min: 10,
      max: 15,
    };

  useEffect(() => {
    if (typeof window === "undefined") return;
    const stored = window.localStorage.getItem(WEEK_START_STORAGE_KEY);
    if (stored && WEEK_START_OPTIONS.some((o) => o.value === stored)) {
      setWeekStartsOn(stored);
    }
  }, []);

  useEffect(() => {
    if (!userData || didHydrateFromApi.current) return;
    didHydrateFromApi.current = true;

    const initial = profileFromApiResponse(userData);
    if (initial) {
      setFormData(initial);
      setOriginalFormData(initial);
    } else {
      setFormData({ ...EMPTY_FORM });
      setOriginalFormData({ ...EMPTY_FORM });
    }
    setHasChanges(false);
    setHydrated(true);
    setProfilePictureFile(null);
    setProfilePicturePreview("");
    setRemoveProfilePicture(false);
  }, [userData]);

  useEffect(() => {
    if (!profilePictureFile) {
      setProfilePicturePreview("");
      return;
    }
    const objectUrl = URL.createObjectURL(profilePictureFile);
    setProfilePicturePreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [profilePictureFile]);

  useEffect(() => {
    const formChanged =
      JSON.stringify(formData) !== JSON.stringify(originalFormData);
    const pictureChanged = profilePictureFile !== null || removeProfilePicture;
    setHasChanges(formChanged || pictureChanged);
  }, [formData, originalFormData, profilePictureFile, removeProfilePicture]);

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    if (name === "first_name" || name === "last_name") {
      if (!/^[A-Za-z\s'-]*$/.test(value)) {
        toast.error(
          "Only letters, spaces, apostrophes (') and hyphens (-) are allowed."
        );
        return;
      }
    }
    setFormData((prev) => ({ ...prev, [name]: value }));
  };

  const handleProfilePictureSelect = (file: File) => {
    setProfilePictureFile(file);
    setRemoveProfilePicture(false);
  };

  const handleWeekStartChange = (value: string) => {
    setWeekStartsOn(value);
    if (typeof window !== "undefined") {
      window.localStorage.setItem(WEEK_START_STORAGE_KEY, value);
    }
  };

  const handleCancel = () => {
    setFormData({ ...originalFormData });
    setProfilePictureFile(null);
    setProfilePicturePreview("");
    setRemoveProfilePicture(false);
    setHasChanges(false);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();

    const phoneValidation = validatePhoneNumber(
      formData.phoneNational,
      getDialCodeForIso(formData.phoneCountryIso),
    );

    if (!phoneValidation.valid) {
      toast.error(phoneValidation.message || "");
      return;
    }

    setSaving(true);

    try {
      const { email, phoneCountryIso, phoneNational, ...rest } = formData;
      const phone = combinePhoneForApiFromIso(phoneCountryIso, phoneNational);

      let profilePictureUrl: string | undefined;

      if (profilePictureFile) {
        toast.loading("Uploading photo…", { id: "profile-upload" });

        const presignedData = await apiClient.getProfilePicturePresignedUrl(
          profilePictureFile.name,
          profilePictureFile.type,
          userData?.active_workspace?.id,
        );

        const uploadResponse = await fetch(presignedData.url, {
          method: "PUT",
          headers: { "Content-Type": profilePictureFile.type },
          body: profilePictureFile,
        });

        if (!uploadResponse.ok) throw new Error("Profile picture upload failed");

        profilePictureUrl = presignedData.publicUrl;
        toast.success("Photo uploaded", { id: "profile-upload" });
      }

      if (removeProfilePicture && !profilePictureFile) {
        profilePictureUrl = "";
      }

      const payload: Record<string, unknown> = { ...rest, phone };
      if (profilePictureUrl !== undefined) {
        payload.profile_picture = profilePictureUrl;
      }

      await apiClient.updateProfile(payload);
      toast.success("Profile saved");
      await mutate();

      setOriginalFormData(formData);
      setProfilePictureFile(null);
      setProfilePicturePreview("");
      setRemoveProfilePicture(false);
      setHasChanges(false);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : "Failed to update profile";
      toast.error(message, { id: "profile-upload" });
    } finally {
      setSaving(false);
    }
  };

  if (error) {
    return (
      <SettingsLayout activeSection="/settings/profile">
        <div className="mx-auto max-w-2xl px-8 py-8">
          <p className="rounded-lg border border-red-200 bg-red-50/50 p-4 text-sm text-red-800">
            Could not load profile.
          </p>
        </div>
      </SettingsLayout>
    );
  }

  if (isLoading && !userData) {
    return (
      <SettingsLayout activeSection="/settings/profile">
        <div className="flex min-h-[40vh] items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
        </div>
      </SettingsLayout>
    );
  }

  const isOlai = getPlanSegmentFromMe(userData) === "individual";

  const avatarUrl =
    profilePicturePreview ||
    (removeProfilePicture ? "" : userData?.user?.avatar);
  const avatarInitial =
    (formData.first_name || formData.email || "?").charAt(0).toUpperCase();

  return (
    <SettingsLayout activeSection="/settings/profile">
      <div className="mx-auto max-w-2xl px-8 py-8">
        <div className="mb-6">
          <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
            Profile
          </h1>
          <p className="mt-1 text-sm text-gray-500">
            {isOlai
              ? "Your account details. To change what people see on your card, edit your card."
              : "Manage your personal details."}
          </p>
        </div>

        <div className="mb-8 flex gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          <p>
            {isOlai
              ? "These details are for your account. Your card has its own details."
              : "Changes to your profile will apply to all of your workspaces."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-8">
          <ProfilePictureBlock
            avatarUrl={avatarUrl}
            initial={avatarInitial}
            disabled={!hydrated || saving}
            onFileSelect={handleProfilePictureSelect}
            olaiCopy={isOlai}
          />

          <div className="grid gap-5 sm:grid-cols-2">
            <div>
              <FieldLabel htmlFor="first_name">First name</FieldLabel>
              <Input
                id="first_name"
                name="first_name"
                value={formData.first_name}
                onChange={handleChange}
                disabled={!hydrated}
                className="h-10 rounded-lg border-gray-200 bg-white"
              />
            </div>
            <div>
              <FieldLabel htmlFor="last_name">Last name</FieldLabel>
              <Input
                id="last_name"
                name="last_name"
                value={formData.last_name}
                onChange={handleChange}
                disabled={!hydrated}
                className="h-10 rounded-lg border-gray-200 bg-white"
              />
            </div>
          </div>

          <div>
            <FieldLabel htmlFor="email">
              {isOlai ? "Email" : "Primary email address"}
            </FieldLabel>
            <div className="relative max-w-xl">
              <Input
                id="email"
                name="email"
                type="email"
                value={formData.email}
                readOnly
                disabled
                className="h-10 rounded-lg border-gray-200 bg-white pr-[4.5rem] text-gray-900"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="absolute right-1.5 top-1/2 h-7 -translate-y-1/2 rounded-md border-gray-200 px-3 text-xs font-medium text-gray-700"
                onClick={() =>
                  toast("Contact your workspace admin to change your email.")
                }
              >
                Edit
              </Button>
            </div>
          </div>

          <div className="border-t border-gray-200 pt-8">
            <h2 className="text-base font-semibold text-gray-900">
              {isOlai ? "Time and reminders" : "Time preferences"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isOlai
                ? "Used for your reminders and meeting times."
                : "Manage your time preferences"}
            </p>
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <div>
                <FieldLabel htmlFor="timezone">
                  {isOlai ? "Time zone" : "Preferred timezone"}
                </FieldLabel>
                <TimezoneSelect
                  value={formData.timezone}
                  onValueChange={(value) =>
                    setFormData((prev) => ({ ...prev, timezone: value }))
                  }
                  disabled={!hydrated}
                  triggerClassName="h-10 rounded-lg border-gray-200 bg-white"
                />
              </div>
              <div>
                <FieldLabel htmlFor="week_starts_on">
                  {isOlai ? "Week starts on" : "Start week on"}
                </FieldLabel>
                <Select
                  value={weekStartsOn}
                  onValueChange={handleWeekStartChange}
                >
                  <SelectTrigger
                    id="week_starts_on"
                    className="h-10 rounded-lg border-gray-200 bg-white"
                  >
                    <SelectValue placeholder="Select day" />
                  </SelectTrigger>
                  <SelectContent>
                    {WEEK_START_OPTIONS.map((opt) => (
                      <SelectItem key={opt.value} value={opt.value}>
                        {opt.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>

          <div className="border-t border-gray-200 pt-8">
            <h2 className="text-base font-semibold text-gray-900">
              {isOlai ? "More about you" : "Additional details"}
            </h2>
            <p className="mt-1 text-sm text-gray-500">
              {isOlai ? "Optional" : "Optional contact information"}
            </p>
            <div className="mt-5 space-y-5">
              <div>
                <FieldLabel>Phone</FieldLabel>
                <div className="flex max-w-xl gap-2">
                  <PhoneCountryCodeSelect
                    value={formData.phoneCountryIso}
                    onValueChange={(value) =>
                      setFormData((prev) => ({
                        ...prev,
                        phoneCountryIso: value,
                      }))
                    }
                    disabled={!hydrated}
                    triggerClassName="h-10 w-[150px] shrink-0 rounded-lg text-sm"
                  />
                  <Input
                    id="phone-national"
                    name="phoneNational"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel-national"
                    value={formData.phoneNational}
                    maxLength={phoneRule.max}
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, "");
                      setFormData((prev) => ({
                        ...prev,
                        phoneNational: digits.slice(0, phoneRule.max),
                      }));
                    }}
                    placeholder="Phone number"
                    disabled={!hydrated}
                    className="h-10 min-w-0 flex-1 rounded-lg"
                  />
                </div>
              </div>
              <div>
                <FieldLabel htmlFor="bio">Bio</FieldLabel>
                <Textarea
                  id="bio"
                  name="bio"
                  value={formData.bio}
                  onChange={handleChange}
                  placeholder={isOlai ? "A line or two about you" : "Optional"}
                  rows={3}
                  disabled={!hydrated}
                  className="max-w-xl resize-none rounded-lg border-gray-200 text-sm"
                />
              </div>
            </div>
          </div>

          <div className="flex justify-end gap-3 border-t border-gray-200 pt-6">
            {hasChanges ? (
              <Button
                type="button"
                variant="outline"
                disabled={saving}
                onClick={handleCancel}
                className="rounded-lg"
              >
                Discard
              </Button>
            ) : null}
            <Button
              type="submit"
              disabled={saving || !hasChanges}
              className="rounded-lg"
            >
              {saving ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Saving
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </div>
        </form>
      </div>
    </SettingsLayout>
  );
}

ProfilePage.getLayout = function getLayout(page: ReactElement) {
  return page;
};
