import { useImperativeHandle, useLayoutEffect, useRef, useState, type ChangeEvent, type InputHTMLAttributes, type Ref } from 'react';
import { isPartialDecimal, normalizeDecimalText, sameDecimal } from '../lib/decimal-text';

type Props = Omit<InputHTMLAttributes<HTMLInputElement>, 'type' | 'inputMode' | 'step' | 'value' | 'defaultValue'> & {
  ref?: Ref<HTMLInputElement>;
  value?: string | number | null;
  defaultValue?: string | number | null;
};

const problemOf = (text: string, min: Props['min']): string => isPartialDecimal(text) ? 'Nhập một số hợp lệ.'
  : min != null && text !== '' && Number(text) < Number(min) ? `Nhập số từ ${min} trở lên.` : '';

/** Ô số thập phân nhận cả dấu chấm và dấu phẩy. `event.target.value` luôn
 * dùng dấu chấm. Số gõ dở hoặc nhỏ hơn `min` được báo qua `validity`. */
export function DecimalInput({ value, defaultValue, min, onChange, ref, ...rest }: Props) {
  const [draft, setDraft] = useState<string | null>(null);
  const inner = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => inner.current!);
  const controlled = value !== undefined;
  const shown = draft != null && sameDecimal(draft, value) ? draft : String(value ?? '');
  // Màn hình có thể tự đặt lại số, khi đó lỗi của chữ gõ trước phải mất theo.
  useLayoutEffect(() => { if (controlled) inner.current?.setCustomValidity(problemOf(shown, min)); }, [controlled, shown, min]);

  function change(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const inputType = (event.nativeEvent as InputEvent).inputType;
    const text = normalizeDecimalText(input.value, inputType === 'insertFromPaste' || inputType === 'insertFromDrop');
    if (text !== input.value) {
      const fromEnd = input.value.length - (input.selectionEnd ?? input.value.length);
      input.value = text;
      const caret = Math.max(0, text.length - fromEnd);
      input.setSelectionRange(caret, caret);
    }
    input.setCustomValidity(problemOf(text, min));
    if (controlled) setDraft(text);
    onChange?.(event);
  }

  return <input {...rest} ref={inner} type="text" inputMode="decimal" autoComplete="off" onChange={change}
    {...(controlled ? { value: shown } : { defaultValue: defaultValue ?? undefined })} />;
}
