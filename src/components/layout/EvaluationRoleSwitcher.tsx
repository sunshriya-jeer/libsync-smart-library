import { useNavigate } from 'react-router-dom'
import { useAuth, type AuthRole } from '../../hooks/useAuth'
import { cn } from '../../utils/cn'

const ROLES: { value: AuthRole; label: string }[] = [
  { value: 'admin', label: 'Admin' },
  { value: 'librarian', label: 'Librarian' },
  { value: 'student', label: 'Student' },
]

export function EvaluationRoleSwitcher() {
  const { isEvaluationMode, profile, switchEvaluationRole } = useAuth()
  const navigate = useNavigate()

  if (!isEvaluationMode) return null

  const activeRole = profile?.role ?? 'admin'

  const handleSwitch = (role: AuthRole) => {
    switchEvaluationRole(role)
    navigate(role === 'student' ? '/student' : '/', { replace: true })
  }

  return (
    <div
      className="inline-flex items-center gap-0.5 rounded-lg border border-amber-200 bg-amber-50/80 p-0.5 text-[11px]"
      role="group"
      aria-label="Hackathon evaluation role switcher"
      title="Temporary Hackathon Evaluation Mode — Switch Role"
    >
      <span className="hidden sm:inline px-1.5 font-semibold text-amber-700">Eval:</span>
      {ROLES.map((item) => (
        <button
          key={item.value}
          type="button"
          onClick={() => handleSwitch(item.value)}
          aria-pressed={activeRole === item.value}
          className={cn(
            'rounded-md px-2 py-1 font-medium transition-colors cursor-pointer',
            activeRole === item.value
              ? 'bg-white text-indigo-700 shadow-2xs font-semibold'
              : 'text-amber-900/75 hover:text-amber-950 hover:bg-amber-100/60'
          )}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
