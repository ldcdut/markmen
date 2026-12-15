import { FormEvent, useEffect, useRef, useState } from "react";
import { Modal } from "./Modal";

type Props = {
  title: string;
  label?: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel?: string;
  allowEmpty?: boolean;
  onCancel: () => void;
  onConfirm: (value: string) => void;
};

export function TextPromptDialog({
  title,
  label,
  initialValue = "",
  placeholder,
  confirmLabel = "确定",
  allowEmpty = false,
  onCancel,
  onConfirm
}: Props) {
  const [value, setValue] = useState(initialValue);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = value.trim();
    if (!allowEmpty && !trimmed) return;
    onConfirm(trimmed);
  };

  return (
    <Modal
      title={title}
      onClose={onCancel}
      width={430}
      footer={
        <>
          <button type="button" className="secondary-button" onClick={onCancel}>取消</button>
          <button
            type="submit"
            form="text-prompt-form"
            className="primary-button"
            disabled={!allowEmpty && !value.trim()}
          >
            {confirmLabel}
          </button>
        </>
      }
    >
      <form id="text-prompt-form" className="prompt-form" onSubmit={submit}>
        {label && <label htmlFor="text-prompt-input">{label}</label>}
        <input
          id="text-prompt-input"
          ref={inputRef}
          className="prompt-input"
          value={value}
          placeholder={placeholder}
          onChange={(event) => setValue(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              onCancel();
            }
          }}
        />
      </form>
    </Modal>
  );
}
