import type { ComponentProps } from "react";
import { usePreference } from "./preferences";
export function PreferenceDetails({ preference, children, ...props }: ComponentProps<"details"> & { preference: string }) {
  const [open, setOpen] = usePreference(`details.${preference}`, Boolean(props.open));
  return <details {...props} open={open} onToggle={e => { setOpen(e.currentTarget.open); props.onToggle?.(e); }}>{children}</details>;
}
