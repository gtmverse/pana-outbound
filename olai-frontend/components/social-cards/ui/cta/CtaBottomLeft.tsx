// @ts-nocheck
import CtaPrimary from "./CtaPrimary";

/** #52 CTA anchored bottom-left in photo-hero layouts (flex child). */
export default function CtaBottomLeft(props: {
  label: string;
  accent: string;
  editable?: boolean;
  onChange?: (key: string, value: string) => void;
}) {
  return <CtaPrimary {...props} large />;
}
