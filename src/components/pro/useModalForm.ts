"use client";
import { useState } from "react";
import { useToast } from "@/components/ui/Toast";

type Result = { error?: string; id?: string } | undefined | void;

/** Modal form state: submits, shows the first server error, toasts on success */
export function useModalForm(
  onSubmit: (fd: FormData) => Promise<Result>,
  success: string,
  after?: (r: Result) => void
) {
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { toast } = useToast();

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending) return;
    const data = new FormData(e.currentTarget);
    setPending(true);
    setError(null);
    try {
      const result = await onSubmit(data);
      if (result && result.error) return setError(result.error);
      setOpen(false);
      toast(success);
      after?.(result);
    } catch {
      setError("Sem conexão com o servidor. Tente de novo.");
    } finally {
      setPending(false);
    }
  }

  return {
    open,
    pending,
    error,
    handleSubmit,
    show: () => {
      setError(null);
      setOpen(true);
    },
    close: () => {
      if (!pending) setOpen(false);
    },
  };
}
