import { Modal } from "./Modal";

type Props = {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  danger?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmDialog({
  title,
  message,
  confirmLabel = "确定",
  cancelLabel = "取消",
  danger = false,
  onCancel,
  onConfirm
}: Props) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      width={430}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onCancel}>{cancelLabel}</button>
          <button
            type="button"
            className={danger ? "danger-button" : "primary-button"}
            onClick={onConfirm}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <p className="confirm-message">{message}</p>
    </Modal>
  );
}
