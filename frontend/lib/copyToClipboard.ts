import toast from "react-hot-toast";

export async function copyTextToClipboard(
  text: string,
  successMessage = "Copied to clipboard",
): Promise<boolean> {
  const value = text?.trim();
  if (!value) return false;

  try {
    await navigator.clipboard.writeText(value);
    toast.success(successMessage);
    return true;
  } catch {
    toast.error("Failed to copy");
    return false;
  }
}
