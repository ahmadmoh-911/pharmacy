import { useEffect, useState } from 'react'

export default function SupplierPicker({ value, suppliers, onPick }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState(value || '')
  useEffect(() => setText(value || ''), [value])
  const q = text.trim().toLowerCase()
  const matches = (q ? suppliers.filter((s) => s.toLowerCase().includes(q)) : suppliers).slice(0, 8)

  const pick = (name) => {
    setText(name)
    onPick(name)
    setOpen(false)
  }

  return (
    <div className="relative">
      <span className="absolute inset-y-0 right-3 flex items-center pointer-events-none text-on-surface-variant">
        <span className="material-symbols-outlined text-[18px]">local_shipping</span>
      </span>
      <input
        className="w-full h-11 pr-10 pl-3 rounded-lg bg-surface-container-low text-on-surface font-body-md text-body-md focus:outline-none focus:ring-2 focus:ring-primary/20"
        placeholder="اختر المورد من القائمة أو اتركه فارغاً (مصدر مجهول)"
        value={text}
        onFocus={() => setOpen(true)}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          setTimeout(() => {
            const typed = text.trim()

            if (typed && !suppliers.some((s) => s.toLowerCase() === typed.toLowerCase())) {
              setText(value || '')
            }

            setOpen(false)
          }, 150)
        }}
      />
      {open && (
        <div className="absolute z-20 right-0 left-0 top-full mt-1 bg-surface-container-lowest rounded-xl shadow-lg border border-surface-container/60 overflow-hidden">
          {matches.length === 0 && (
            <div className="p-3 font-body-sm text-body-sm text-on-surface-variant">
              لا يوجد مورد بهذا الاسم — أضفه أولاً من شاشة الموردين.
            </div>
          )}
          {matches.map((name) => (
            <button
              type="button"
              onMouseDown={(e) => {
                e.preventDefault()
                pick(name)
              }}
              className="w-full text-right px-3 py-2.5 font-label-sm text-label-sm text-on-surface hover:bg-surface-container flex items-center gap-2"
              key={name}
            >
              <span className="material-symbols-outlined text-[16px] text-primary">
                local_shipping
              </span>
              {name}
            </button>
          ))}
          {text.trim() !== '' &&
            !suppliers.some((s) => s.toLowerCase() === text.trim().toLowerCase()) && (
              <div className="p-2.5 font-label-sm text-label-sm text-on-surface-variant border-t border-surface-container/60">
                اختر من القائمة فقط — أو اتركه فارغاً للمصدر المجهول
              </div>
            )}
        </div>
      )}
      {text.trim() === '' && (
        <span className="font-label-sm text-label-sm text-on-surface-variant">
          سيُسجل الصنف بمصدر «مجهول».
        </span>
      )}
    </div>
  )
}
