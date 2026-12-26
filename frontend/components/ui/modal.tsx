import { DialogFrame, type OverlayProps } from "@/components/ui/dialog-frame";

export type ModalProps = OverlayProps;

export function Modal(props: ModalProps) {
  return <DialogFrame {...props} placement="center" />;
}
