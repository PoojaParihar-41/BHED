import { DialogFrame, type OverlayProps } from "@/components/ui/dialog-frame";

export type DrawerProps = OverlayProps;

export function Drawer(props: DrawerProps) {
  return <DialogFrame {...props} placement="right" />;
}
