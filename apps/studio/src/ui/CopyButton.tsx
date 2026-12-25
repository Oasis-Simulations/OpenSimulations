import { useState } from 'react';
import { Button } from './Button';

/** Copies a text. Where the browser does not allow it, the element that shows the text is selected, for the person to copy it. */
export function CopyButton({ text, shownIn, name, disabled }: { text: string; shownIn: string; name: string; disabled?: boolean }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Button
      kind="solid"
      disabled={disabled}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(text);
        } catch {
          setCopied(null);
          getSelection()?.selectAllChildren(document.getElementById(shownIn)!);
        }
      }}
    >
      {copied === text ? 'Copied' : name}
    </Button>
  );
}
