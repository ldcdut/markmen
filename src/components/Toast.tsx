import { CircleAlert, CircleCheck, Info, X } from "lucide-react";

type Props = {
  message: string;
  type?: "success" | "error" | "info";
  onClose: () => void;
};

export function Toast({ message, type = "info", onClose }: Props) {
  const Icon = type === "success" ? CircleCheck : type === "error" ? CircleAlert : Info;
  return (
    <div className={`toast toast-${type}`} role="status">
      <Icon size={17} />
      <span>{message}</span>
      <button type="button" onClick={onClose} title="关闭">
        <X size={13} />
      </button>
    </div>
  );
}
