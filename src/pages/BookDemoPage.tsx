import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertCircle,
  Armchair,
  ArrowRight,
  BarChart3,
  BookOpenCheck,
  Briefcase,
  Building2,
  Calendar,
  CheckCircle2,
  Clock,
  Clock3,
  ClipboardList,
  EyeOff,
  History,
  LayoutDashboard,
  LoaderCircle,
  Mail,
  Menu,
  Phone,
  QrCode,
  ShieldCheck,
  Timer,
  User,
  Users,
  X,
} from 'lucide-react'
import { Button } from '../components/ui/Button'
import { submitDemoEnquiry } from '../services/demoEnquiryService'

const WHATSAPP_PREFILL_MESSAGE =
  'Hello LibSync Team! I am interested in your Smart Library Management System. I would like to know more about your software and discuss a possible demo for my institution or library.'

function getTodayIsoDate(): string {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getConfiguredWhatsAppHref(): string | null {
  const raw = import.meta.env.VITE_WHATSAPP_NUMBER
  if (typeof raw !== 'string') return null
  const digits = raw.replace(/\D/g, '')
  if (digits.length < 7) return null
  return `https://wa.me/${digits}?text=${encodeURIComponent(WHATSAPP_PREFILL_MESSAGE)}`
}

const PROBLEMS = [
  {
    icon: ClipboardList,
    title: 'Manual Attendance Records',
    description: 'Paper registers and spreadsheets slow down entry desks and create error-prone logs.',
  },
  {
    icon: Armchair,
    title: 'Difficulty Tracking Available Seats',
    description: 'Students walk floor to floor searching for open seats without knowing real-time capacity.',
  },
  {
    icon: Users,
    title: 'Time-Consuming Student Management',
    description: 'Verifying student IDs, barcodes, and active statuses manually bottlenecks daily circulation.',
  },
  {
    icon: EyeOff,
    title: 'Lack of Real-Time Visibility',
    description: 'Staff lack a live view of current occupancy, peak hours, and section utilization.',
  },
  {
    icon: Clock3,
    title: 'Inefficient Daily Operations',
    description: 'Disconnected tools make handling check-ins, seat holds, and session history tedious.',
  },
]

const FEATURES = [
  {
    icon: QrCode,
    title: 'QR & Barcode Attendance',
    description:
      'Scan student college barcodes or QR passes at the desk for instant check-in and check-out verification.',
  },
  {
    icon: Armchair,
    title: 'Real-Time Seat Availability',
    description:
      'Monitor live seat status—free, occupied, reserved, or maintenance—across library sections A through D.',
  },
  {
    icon: Timer,
    title: '30-Minute Seat Reservations',
    description:
      'Students can reserve an available seat from their portal with automatic 30-minute hold expiration.',
  },
  {
    icon: Users,
    title: 'Student Management',
    description:
      'Maintain verified student records, institutional IDs, college barcodes, and printable digital library passes.',
  },
  {
    icon: History,
    title: 'Session Tracking & History',
    description:
      'Track active library visits, entry/exit timestamps, and complete historical session durations.',
  },
  {
    icon: LayoutDashboard,
    title: 'Admin & Librarian Dashboards',
    description:
      'Dedicated role-based views for administrators, librarians, and students with secure tenant isolation.',
  },
  {
    icon: BarChart3,
    title: 'Reports & Insights',
    description:
      'Analyze visit volume over time, peak library hours, section usage, and overall seat utilization.',
  },
]

const BENEFITS = [
  {
    title: 'Built for Academic & Institutional Libraries',
    description:
      'Designed specifically around college circulation desks, student ID cards, and multi-section reading rooms.',
  },
  {
    title: 'Role-Isolated Access Control',
    description:
      'Separate portals for Admins, Librarians, and Students backed by database-level Row Level Security.',
  },
  {
    title: 'Guided Onboarding & Walkthrough',
    description:
      'Every institution receives a live demo and assisted setup before provisioning—no guesswork.',
  },
  {
    title: 'Zero Unnecessary Complexity',
    description:
      'Runs in any modern browser on desktop, tablet, or mobile without proprietary kiosk hardware.',
  },
]

export function BookDemoPage() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)
  const [institutionName, setInstitutionName] = useState('')
  const [contactPerson, setContactPerson] = useState('')
  const [designation, setDesignation] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [preferredDemoDate, setPreferredDemoDate] = useState('')
  const [preferredDemoTime, setPreferredDemoTime] = useState('')
  const [message, setMessage] = useState('')

  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const [isSubmitted, setIsSubmitted] = useState(false)

  const todayIso = getTodayIsoDate()
  const whatsappHref = getConfiguredWhatsAppHref()

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false)
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
  }

  const validateForm = (): string | null => {
    const trimmedInstitution = institutionName.trim()
    const trimmedContact = contactPerson.trim()
    const trimmedDesignation = designation.trim()
    const trimmedPhone = phone.trim()
    const trimmedEmail = email.trim()
    const trimmedTime = preferredDemoTime.trim()
    const trimmedMessage = message.trim()

    if (trimmedInstitution.length < 2 || trimmedInstitution.length > 200) {
      return 'Please enter your organization or library name (2–200 characters).'
    }

    if (trimmedContact.length < 2 || trimmedContact.length > 120) {
      return 'Please enter the contact person name (2–120 characters).'
    }

    if (trimmedDesignation.length > 100) {
      return 'Designation must be 100 characters or fewer.'
    }

    const phoneDigits = trimmedPhone.replace(/\D/g, '')
    if (!/^[+\d\s()-]{7,30}$/.test(trimmedPhone) || phoneDigits.length < 7 || phoneDigits.length > 15) {
      return 'Please enter a valid phone or WhatsApp number.'
    }

    if (
      trimmedEmail.length < 5 ||
      trimmedEmail.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)
    ) {
      return 'Please enter a valid email address.'
    }

    if (!preferredDemoDate) {
      return 'Please select a preferred demo date.'
    }

    if (!trimmedTime || trimmedTime.length < 2 || trimmedTime.length > 50) {
      return 'Please select a preferred demo time.'
    }

    if (trimmedMessage.length > 1800) {
      return 'Additional message must be 1800 characters or fewer.'
    }

    return null
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (isSubmitting) return

    setFormError(null)
    const validationError = validateForm()
    if (validationError) {
      setFormError(validationError)
      return
    }

    setIsSubmitting(true)
    try {
      await submitDemoEnquiry({
        institutionName,
        contactPerson,
        designation,
        phone,
        email,
        preferredDemoDate,
        preferredDemoTime,
        message,
      })
      setIsSubmitted(true)
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to submit demo enquiry. Please try again.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const handleReset = () => {
    setInstitutionName('')
    setContactPerson('')
    setDesignation('')
    setPhone('')
    setEmail('')
    setPreferredDemoDate('')
    setPreferredDemoTime('')
    setMessage('')
    setFormError(null)
    setIsSubmitted(false)
  }

  return (
    <div className="min-h-screen bg-white text-slate-900">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3.5 sm:px-6">
          <Link to="/book-demo" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#0a1628] text-white shadow-xs">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <div>
              <span className="text-lg font-bold tracking-tight text-[#0a1628]">LibSync</span>
              <span className="hidden sm:inline-block ml-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                Smart Library SaaS
              </span>
            </div>
          </Link>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <button type="button" onClick={() => scrollToSection('problem')} className="hover:text-[#0a1628] transition-colors">
              The Problem
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="hover:text-[#0a1628] transition-colors">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('why-libsync')} className="hover:text-[#0a1628] transition-colors">
              Why LibSync
            </button>
            <button type="button" onClick={() => scrollToSection('book-demo-form')} className="hover:text-[#0a1628] transition-colors">
              Book a Demo
            </button>
          </nav>

          <div className="hidden md:flex items-center gap-3">
            <Link
              to="/login"
              className="rounded-lg px-3.5 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 transition-colors"
            >
              Sign In
            </Link>
            <Button type="button" size="sm" onClick={() => scrollToSection('book-demo-form')}>
              Book a Free Demo
            </Button>
          </div>

          <button
            type="button"
            className="md:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
            aria-label="Toggle navigation menu"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-100 bg-white px-4 py-4 space-y-2">
            <button type="button" onClick={() => scrollToSection('problem')} className="block w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              The Problem
            </button>
            <button type="button" onClick={() => scrollToSection('features')} className="block w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Features
            </button>
            <button type="button" onClick={() => scrollToSection('why-libsync')} className="block w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
              Why LibSync
            </button>
            <button type="button" onClick={() => scrollToSection('book-demo-form')} className="block w-full text-left rounded-lg px-3 py-2 text-sm font-medium text-indigo-600 hover:bg-indigo-50">
              Book a Free Demo
            </button>
            <Link to="/login" className="block w-full rounded-lg px-3 py-2 text-sm font-semibold text-slate-900 hover:bg-slate-50">
              Sign In
            </Link>
          </div>
        )}
      </header>

      {/* 1. Hero Section */}
      <section className="relative overflow-hidden bg-gradient-to-br from-[#071021] via-[#0a1628] to-[#13294b] text-white">
        <div className="mx-auto grid max-w-6xl gap-12 px-4 py-16 sm:px-6 sm:py-24 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-indigo-400/30 bg-indigo-500/15 px-3.5 py-1 text-xs font-semibold text-indigo-200">
              <ShieldCheck className="h-3.5 w-3.5 text-indigo-300" />
              Smart Library &amp; Real-Time Seat Management
            </div>

            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-5xl sm:leading-[1.12]">
              Transform Your Library Into a Smarter Learning Space.
            </h1>

            <p className="max-w-2xl text-base text-slate-300 sm:text-lg leading-relaxed">
              LibSync modernizes daily library operations with QR and barcode attendance, live seat occupancy
              tracking, 30-minute student seat reservations, and actionable usage insights—built for colleges
              and institutional libraries.
            </p>

            <div className="flex flex-col gap-3 pt-2 sm:flex-row sm:items-center">
              <Button
                type="button"
                size="lg"
                className="bg-indigo-500 hover:bg-indigo-400 text-white shadow-lg shadow-indigo-950/40"
                onClick={() => scrollToSection('book-demo-form')}
                icon={<ArrowRight className="h-4 w-4" />}
              >
                Book a Free Demo
              </Button>
              <button
                type="button"
                onClick={() => scrollToSection('features')}
                className="inline-flex items-center justify-center rounded-lg border border-white/20 bg-white/5 px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-white/10"
              >
                Explore Features
              </button>
            </div>
          </div>

          {/* Honest Product Architecture Snapshot Card (non-fabricated overview of real modules) */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl border border-white/15 bg-white/5 p-6 backdrop-blur-sm shadow-2xl">
              <div className="flex items-center justify-between border-b border-white/10 pb-4">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                    Unified Operations Suite
                  </p>
                  <p className="mt-0.5 text-base font-semibold text-white">Three Dedicated Portals</p>
                </div>
                <BookOpenCheck className="h-6 w-6 text-indigo-300" />
              </div>

              <div className="mt-4 space-y-3">
                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Admin Portal</span>
                    <span className="rounded-full bg-indigo-500/20 px-2.5 py-0.5 text-[11px] font-medium text-indigo-200">
                      Full Control
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Manage students, seats, library settings, sessions, and analytics reports.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Librarian Desk</span>
                    <span className="rounded-full bg-blue-500/20 px-2.5 py-0.5 text-[11px] font-medium text-blue-200">
                      Live Circulation
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    Scan QR/college barcodes for fast entry/exit and monitor section occupancy.
                  </p>
                </div>

                <div className="rounded-xl border border-white/10 bg-white/5 p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-semibold text-white">Student Pass Portal</span>
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200">
                      Self-Service
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-300">
                    View live seat availability, reserve seats for 30 minutes, and check visit history.
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. The Problem */}
      <section id="problem" className="bg-slate-50 py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">The Problem</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#0a1628] sm:text-3xl">
              Traditional library workflows slow down both staff and students.
            </h2>
            <p className="mt-3 text-sm text-slate-600 sm:text-base">
              Without real-time occupancy and digital attendance, circulation desks spend hours on manual tasks
              while students struggle to find open study seats.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {PROBLEMS.map((item) => {
              const Icon = item.icon
              return (
                <div
                  key={item.title}
                  className="rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs transition-shadow hover:shadow-md"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-50 text-rose-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-[#0a1628]">{item.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{item.description}</p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 3. Introducing LibSync */}
      <section className="bg-white py-16 sm:py-20 border-y border-slate-100">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="rounded-2xl bg-[#0a1628] px-6 py-10 text-white sm:px-12 sm:py-14">
            <div className="grid gap-8 lg:grid-cols-12 lg:items-center">
              <div className="lg:col-span-8 space-y-4">
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300">
                  Introducing LibSync
                </p>
                <h2 className="text-2xl font-bold tracking-tight sm:text-3xl">
                  One streamlined system for attendance, seating, and library visibility.
                </h2>
                <p className="text-sm text-slate-300 sm:text-base leading-relaxed">
                  LibSync replaces manual registers with fast QR and college-barcode scanning, automatically
                  assigns and updates seat status in real time, and gives library leadership clear daily
                  operational visibility—without disrupting existing campus workflows.
                </p>
              </div>
              <div className="lg:col-span-4 flex lg:justify-end">
                <Button
                  type="button"
                  size="lg"
                  className="bg-white text-[#0a1628] hover:bg-slate-100"
                  onClick={() => scrollToSection('book-demo-form')}
                >
                  Schedule Your Walkthrough
                </Button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4. Product Features */}
      <section id="features" className="bg-white py-16 sm:py-24">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Product Features</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#0a1628] sm:text-3xl">
              Everything your library team needs to run smoothly.
            </h2>
            <p className="mt-3 text-sm text-slate-600 sm:text-base">
              Built around the day-to-day workflows of college librarians, administrators, and students.
            </p>
          </div>

          <div className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map((feature) => {
              const Icon = feature.icon
              return (
                <div
                  key={feature.title}
                  className="rounded-2xl border border-slate-200/80 bg-slate-50/60 p-6 transition-all hover:border-indigo-200 hover:bg-white hover:shadow-md"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="mt-4 text-base font-semibold text-[#0a1628]">{feature.title}</h3>
                  <p className="mt-2 text-sm text-slate-600 leading-relaxed">{feature.description}</p>
                </div>
              )
            })}
          </div>
        </div>
      </section>

      {/* 5. Why Choose LibSync */}
      <section id="why-libsync" className="bg-slate-50 py-16 sm:py-24 border-t border-slate-200/70">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Why Choose LibSync</p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-[#0a1628] sm:text-3xl">
              Practical benefits from day one.
            </h2>
          </div>

          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {BENEFITS.map((benefit) => (
              <div
                key={benefit.title}
                className="flex items-start gap-4 rounded-2xl border border-slate-200/80 bg-white p-6 shadow-xs"
              >
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600" />
                <div>
                  <h3 className="text-base font-semibold text-[#0a1628]">{benefit.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-600 leading-relaxed">{benefit.description}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 6. Book a Free Demo */}
      <section id="book-demo-form" className="bg-white py-16 sm:py-24 border-t border-slate-200/70">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 sm:px-6 lg:grid-cols-12 lg:items-start">
          <div className="lg:col-span-5 space-y-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-indigo-600">Book a Free Demo</p>
            <h2 className="text-2xl font-bold tracking-tight text-[#0a1628] sm:text-3xl">
              See LibSync in action for your library.
            </h2>
            <p className="text-sm text-slate-600 sm:text-base leading-relaxed">
              Submit your preferred date and time. Our team will reach out by phone or WhatsApp to walk
              through the platform, answer your questions, and discuss plans tailored to your institution.
            </p>

            <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50 p-5 text-sm text-slate-700">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>Live walkthrough of Admin, Librarian, and Student portals</span>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>Discussion of your seat layout, student volume, and onboarding</span>
              </div>
              <div className="flex items-start gap-3">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
                <span>Direct follow-up via phone or WhatsApp—no self-serve guesswork</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-slate-200/90 bg-white p-6 shadow-sm sm:p-8">
              {isSubmitted ? (
                <div className="space-y-5">
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-900 flex items-start gap-3">
                    <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-600 mt-0.5" />
                    <div>
                      <p className="text-base font-semibold">Demo enquiry submitted successfully!</p>
                      <p className="mt-1.5 text-sm text-emerald-800 leading-relaxed">
                        Thank you for contacting LibSync. Our team will reach out to your organization shortly
                        by phone or WhatsApp to confirm your demo session.
                      </p>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <Button type="button" variant="secondary" size="lg" className="w-full" onClick={handleReset}>
                      Submit another enquiry
                    </Button>
                    <Link to="/login" className="block w-full">
                      <Button type="button" variant="primary" size="lg" className="w-full">
                        Go to Sign In
                      </Button>
                    </Link>
                  </div>
                </div>
              ) : (
                <form className="space-y-4" onSubmit={handleSubmit} noValidate>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Organization / Library Name <span className="text-rose-500">*</span>
                    <span className="relative mt-1.5 block">
                      <Building2 className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={institutionName}
                        onChange={(e) => setInstitutionName(e.target.value)}
                        disabled={isSubmitting}
                        required
                        maxLength={200}
                        className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                        placeholder="e.g. St. Xavier's Central Library"
                      />
                    </span>
                  </label>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Contact Person Name <span className="text-rose-500">*</span>
                      <span className="relative mt-1.5 block">
                        <User className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={contactPerson}
                          onChange={(e) => setContactPerson(e.target.value)}
                          disabled={isSubmitting}
                          required
                          maxLength={120}
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                          placeholder="e.g. Dr. Ananya Kulkarni"
                        />
                      </span>
                    </label>

                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Designation <span className="font-normal normal-case text-slate-400">(optional)</span>
                      <span className="relative mt-1.5 block">
                        <Briefcase className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={designation}
                          onChange={(e) => setDesignation(e.target.value)}
                          disabled={isSubmitting}
                          maxLength={100}
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                          placeholder="e.g. Chief Librarian"
                        />
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Phone / WhatsApp Number <span className="text-rose-500">*</span>
                      <span className="relative mt-1.5 block">
                        <Phone className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          disabled={isSubmitting}
                          required
                          maxLength={30}
                          autoComplete="tel"
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                          placeholder="+91 98765 43210"
                        />
                      </span>
                    </label>

                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Email Address <span className="text-rose-500">*</span>
                      <span className="relative mt-1.5 block">
                        <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          disabled={isSubmitting}
                          required
                          maxLength={254}
                          autoComplete="email"
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                          placeholder="library@college.edu"
                        />
                      </span>
                    </label>
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Preferred Demo Date <span className="text-rose-500">*</span>
                      <span className="relative mt-1.5 block">
                        <Calendar className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="date"
                          value={preferredDemoDate}
                          onChange={(e) => setPreferredDemoDate(e.target.value)}
                          disabled={isSubmitting}
                          min={todayIso}
                          required
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                        />
                      </span>
                    </label>

                    <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                      Preferred Demo Time <span className="text-rose-500">*</span>
                      <span className="relative mt-1.5 block">
                        <Clock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                        <input
                          type="time"
                          value={preferredDemoTime}
                          onChange={(e) => setPreferredDemoTime(e.target.value)}
                          disabled={isSubmitting}
                          required
                          className="w-full rounded-lg border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 outline-hidden transition-colors focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                        />
                      </span>
                    </label>
                  </div>

                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-700">
                    Additional Message <span className="font-normal normal-case text-slate-400">(optional)</span>
                    <textarea
                      value={message}
                      onChange={(e) => setMessage(e.target.value)}
                      disabled={isSubmitting}
                      rows={3}
                      maxLength={1800}
                      className="mt-1.5 w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-hidden transition-colors placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 disabled:bg-slate-50"
                      placeholder="Share your library capacity, student count, or any specific requirements..."
                    />
                  </label>

                  {formError && (
                    <div
                      className="flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700 leading-relaxed"
                      role="alert"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
                      <span>{formError}</span>
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full bg-[#0a1628] hover:bg-[#13294b] text-white"
                    disabled={isSubmitting}
                    icon={isSubmitting ? <LoaderCircle className="h-4 w-4 animate-spin" /> : undefined}
                  >
                    {isSubmitting ? 'Submitting Enquiry...' : 'Book a Free Demo'}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 9. Footer */}
      <footer className="bg-[#0a1628] text-slate-300">
        <div className="mx-auto max-w-6xl px-4 py-12 sm:px-6">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="sm:col-span-2 space-y-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-500 text-white">
                  <BookOpenCheck className="h-5 w-5" />
                </div>
                <span className="text-lg font-bold tracking-tight text-white">LibSync</span>
              </div>
              <p className="max-w-md text-sm text-slate-400 leading-relaxed">
                Smart Library &amp; Real-Time Seat Management System for colleges and institutional libraries.
              </p>
            </div>

            <div className="space-y-2.5 text-sm">
              <p className="font-semibold text-white">Product</p>
              <button type="button" onClick={() => scrollToSection('problem')} className="block text-slate-400 hover:text-white transition-colors">
                The Problem
              </button>
              <button type="button" onClick={() => scrollToSection('features')} className="block text-slate-400 hover:text-white transition-colors">
                Features
              </button>
              <button type="button" onClick={() => scrollToSection('why-libsync')} className="block text-slate-400 hover:text-white transition-colors">
                Why LibSync
              </button>
              <button type="button" onClick={() => scrollToSection('book-demo-form')} className="block text-slate-400 hover:text-white transition-colors">
                Book a Free Demo
              </button>
            </div>

            <div className="space-y-2.5 text-sm">
              <p className="font-semibold text-white">Access &amp; Contact</p>
              <Link to="/login" className="block text-slate-400 hover:text-white transition-colors">
                Staff &amp; Student Sign In
              </Link>
              <Link to="/register" className="block text-slate-400 hover:text-white transition-colors">
                Student Pass Registration
              </Link>
              {whatsappHref ? (
                <a
                  href={whatsappHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block text-emerald-400 hover:text-emerald-300 transition-colors"
                >
                  Chat on WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => scrollToSection('book-demo-form')}
                  className="block text-slate-400 hover:text-white transition-colors"
                >
                  Request Demo Callback
                </button>
              )}
            </div>
          </div>

          <div className="mt-10 border-t border-white/10 pt-6 flex flex-col gap-2 text-xs text-slate-400 sm:flex-row sm:items-center sm:justify-between">
            <span>&copy; {new Date().getFullYear()} LibSync Smart Library. All rights reserved.</span>
            <span>Guided onboarding for institutional libraries.</span>
          </div>
        </div>
      </footer>

      {/* 7. Floating WhatsApp Button */}
      {whatsappHref && (
        <a
          href={whatsappHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with LibSync on WhatsApp"
          title="Chat with LibSync on WhatsApp"
          className="fixed bottom-5 right-5 z-50 flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-lg shadow-slate-900/25 transition-transform hover:scale-105 hover:bg-[#20bd5a] focus:outline-hidden focus:ring-4 focus:ring-emerald-300"
        >
          <svg
            viewBox="0 0 32 32"
            className="h-7 w-7 fill-current"
            aria-hidden="true"
          >
            <path d="M16.004 2.667C8.64 2.667 2.667 8.64 2.667 16.004c0 2.352.616 4.648 1.787 6.67L2.56 29.59l7.09-1.858a13.28 13.28 0 0 0 6.354 1.61h.006c7.363 0 13.337-5.973 13.337-13.337 0-3.562-1.387-6.911-3.906-9.431a13.25 13.25 0 0 0-9.437-3.907zm0 24.426h-.005a11.06 11.06 0 0 1-5.637-1.543l-.404-.24-4.207 1.103 1.123-4.101-.264-.42a11.03 11.03 0 0 1-1.693-5.888c0-6.112 4.973-11.085 11.088-11.085 2.961 0 5.744 1.154 7.837 3.249a11.01 11.01 0 0 1 3.247 7.84c0 6.113-4.974 11.085-11.085 11.085zm6.08-8.303c-.333-.167-1.972-.973-2.278-1.084-.305-.111-.527-.167-.75.167-.222.333-.861 1.084-1.055 1.306-.194.222-.389.25-.722.083-.333-.167-1.407-.519-2.68-1.654-.991-.884-1.66-1.975-1.854-2.309-.194-.333-.021-.513.146-.68.15-.149.333-.389.5-.583.167-.194.222-.333.333-.556.111-.222.056-.417-.028-.583-.083-.167-.75-1.806-1.028-2.473-.271-.651-.546-.563-.75-.573-.194-.01-.417-.012-.639-.012s-.583.083-.889.417c-.305.333-1.167 1.14-1.167 2.779s1.194 3.223 1.361 3.445c.167.222 2.35 3.588 5.694 5.032.796.344 1.417.549 1.901.703.799.254 1.526.218 2.101.132.641-.096 1.972-.806 2.25-1.584.278-.778.278-1.445.194-1.584-.083-.139-.305-.222-.639-.389z" />
          </svg>
        </a>
      )}
    </div>
  )
}
