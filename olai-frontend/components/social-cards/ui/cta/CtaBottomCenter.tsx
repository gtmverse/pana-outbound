// @ts-nocheck
import CtaPrimary from "./CtaPrimary";

/** #53 Centered CTA for clean/gradient layouts. */
export default function CtaBottomCenter(props: {
  label: string;
  accent: string;
  editable?: boolean;
  onChange?: (key: string, value: string) => void;
}) {
  return (
    <CtaPrimary
      {...props}
      large
      style={{ alignSelf: "center", marginTop: 48 }}
    />
  );
}
