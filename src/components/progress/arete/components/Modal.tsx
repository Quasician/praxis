import { useEffect, useRef, type FormEvent, type ReactNode } from 'react'

/** A form over everything: Escape, or a press outside it, closes it. */
export function Modal({ onClose, onSubmit, children }: { onClose: () => void; onSubmit: (e: FormEvent) => unknown; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal()
  }, [])
  return (
    <dialog
      ref={ref}
      className="modal"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <form onSubmit={(e) => void onSubmit(e)}>{children}</form>
    </dialog>
  )
}
