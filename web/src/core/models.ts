// Rows as the API returns them, with the Arabic names of their states.
export type Tone = 'leaf' | 'saffron' | 'rose' | 'sky' | 'mute'
export type Labels = Record<string, [label: string, tone: Tone]>
type Id = string

export interface Student { id: Id; full_name: string; birth_date: string | null; gender: 'male' | 'female'; guardian_id: Id; circle_id: Id | null; status: string; medical_notes: string | null; qr_token: string; joined_on: string }
export interface Circle { id: Id; name: string; level: string; teacher_id: Id | null; teacher_name: string | null; capacity: number; room: string | null; days: number[]; starts_at: string | null; ends_at: string | null; active: boolean; students_count: number }
export interface Guardian { id: Id; full_name: string; phone: string; relation: string | null }
export interface Teacher { id: Id; full_name: string; specialization: string | null; active: boolean; phone?: string | null }
export interface Recitation { id: Id; session_id: Id; student_id: Id; date: string; track: 'new' | 'near' | 'far'; ayahs: string; memory_mistakes: number; tajweed_mistakes: number; vowel_mistakes: number; mastery: 'excellent' | 'good' | 'average' | 'weak'; accepted: boolean; note: string | null; recorded_by_name: string | null; voided_at: string | null }
export interface Assignment { student_id: Id; track: 'new' | 'near' | 'far'; ayahs: string; assigned_on: string }
export interface Attendance { student_id: Id; date: string; status: string; method: string }
export interface Excuse { id: Id; student_id: Id; from_date: string; to_date: string; reason: string; note: string | null; attachment_path: string | null; status: string; decision_note: string | null; created_at: string }
export interface Behavior { id: Id; student_id: Id; kind: string; category: string; description: string; points: number; shared: boolean; recorded_by_name: string | null; created_at: string }
export interface LedgerEntry { id: number; student_id: Id; delta: number; source: string; reason: string; date: string }
export interface Exam { id: Id; kind: 'periodic' | 'official'; title: string; circle_id: Id; date: string; time: string | null; scope: string | null; scope_note: string | null; rubric: { key: string; label: string; max: number }[]; total_marks: number; pass_percent: number; certificate_type: string | null; published_at: string | null }
export interface ExamEntry { exam_id: Id; student_id: Id; absent: boolean; scores: Record<string, number> | null; total: number | null; percent: number | null; passed: boolean | null; grade: string | null; note: string | null }
export interface Certificate { id: Id; serial: string; verify_code: string; student_id: Id; student_name: string; circle_name: string | null; teacher_name: string | null; type: string; grade: string | null; note: string | null; issued_on: string; issued_by_name: string | null; revoked_at: string | null }
export interface News { id: Id; title: string; body: string; audience: string; needs_ack: boolean; pinned: boolean; published_by_name: string | null; created_at: string }
export interface Notification { id: Id; type: string; title: string; body: string | null; link: string | null; created_at: string }
export interface Conversation { id: Id; guardian_id: Id; teacher_id: Id | null; last_message: string; last_at: string; guardian_unread: number; staff_unread: number }
export interface Message { id: Id; from_family: boolean; sender_name: string; body: string; created_at: string }
export interface Invoice { id: Id; student_id: Id; student_name: string; period: string; description: string; gross: number; discount: number; amount: number; paid: number; remaining: number; due_on: string; status: string }
export interface Payment { id: Id; receipt_no: string; invoice_id: Id; amount: number; method: string; date: string; note: string | null; received_by_name: string | null; voided_at: string | null; void_reason: string | null }
export interface Application { id: Id; track_code: string; status: string; full_name: string; birth_date: string; gender: string; national_id: string | null; school_stage: string | null; guardian_name: string; relation: string | null; phone: string; email: string | null; level: string | null; juz_count: number; notes: string | null; interview_at: string | null; decision_reason: string | null; internal_note: string | null; review_on: string | null; decided_by_name: string | null; student_id: Id | null; created_at: string }
export interface AcademyEvent { id: Id; title: string; type: string; date: string; time: string | null; place: string | null; audience: string; description: string | null }
export interface Pulse { students: number; marked_today: number; present_today: number; recited_today: number; new_ayahs_week: number; unread: number; messages: number; acks: number; applications?: number; inquiries?: number; excuses?: number; redemptions?: number; overdue?: number }

export const ATTENDANCE: Labels = { present: ['حاضر', 'leaf'], late: ['متأخر', 'saffron'], absent: ['غائب', 'rose'], excused: ['بعذر', 'sky'], early_leave: ['انصرف مبكرًا', 'saffron'] }
export const MASTERY_TONE: Labels = { excellent: ['ممتاز', 'leaf'], good: ['جيد', 'sky'], average: ['متوسط', 'saffron'], weak: ['ضعيف', 'rose'] }
export const STUDENT_STATUS: Labels = { active: ['منتظم', 'leaf'], paused: ['موقوف مؤقتًا', 'saffron'], graduated: ['متخرّج', 'sky'], withdrawn: ['منسحب', 'mute'] }
export const REQUEST: Labels = { pending: ['بانتظار الموافقة', 'saffron'], approved: ['مقبول', 'leaf'], rejected: ['غير مقبول', 'rose'], delivered: ['سُلّم', 'sky'] }
export const APPLICATION: Labels = { pending: ['جديد', 'saffron'], reviewing: ['قيد المراجعة', 'sky'], interview: ['مقابلة', 'sky'], waitlisted: ['قائمة الانتظار', 'mute'], approved: ['مقبول', 'leaf'], rejected: ['معتذر عنه', 'rose'] }
export const INVOICE: Labels = { due: ['مستحقة', 'saffron'], partial: ['مدفوعة جزئيًا', 'sky'], overdue: ['متأخرة', 'rose'], paid: ['مدفوعة', 'leaf'], cancelled: ['ملغاة', 'mute'] }
export const VISIT: Labels = { requested: ['طلب جديد', 'saffron'], confirmed: ['مؤكد', 'sky'], inside: ['داخل الدار', 'leaf'], done: ['انتهت', 'mute'], cancelled: ['ملغاة', 'rose'] }
export const INQUIRY: Labels = { open: ['جديد', 'saffron'], in_progress: ['قيد المتابعة', 'sky'], closed: ['مغلق', 'leaf'] }
export const BEHAVIOR: Labels = { positive: ['إيجابي', 'leaf'], warning: ['تنبيه', 'saffron'], negative: ['مخالفة', 'rose'] }
export const BEHAVIOR_CATEGORIES = ['حفظ وتسميع', 'أدب وسلوك', 'حضور وانضباط', 'تعاون وتميّز']
export const METHODS: Record<string, string> = { cash: 'نقدي', instapay: 'إنستاباي', vodafone: 'فودافون كاش', fawry: 'فوري', bank: 'تحويل بنكي' }
export const AUDIENCES: Record<string, string> = { all: 'الجميع', families: 'الطلاب وأولياء الأمور', parents: 'أولياء الأمور', students: 'الطلاب', teachers: 'المحفّظون' }
export const LEVELS = ['مبتدئ', 'متوسط', 'متقدم']
export const WEEK = ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة']
export const EXCUSE_REASONS = ['مرض', 'سفر', 'ظرف عائلي', 'امتحان مدرسي', 'سبب آخر']
export const CERTIFICATES = ['حفظ جزء عمّ', 'حفظ جزء كامل', 'حفظ خمسة أجزاء', 'حفظ عشرة أجزاء', 'حفظ خمسة عشر جزءًا', 'ختم القرآن الكريم', 'التميّز في التجويد', 'طالب الشهر']
export const EVENTS: Record<string, string> = { celebration: 'حفل تكريم', competition: 'مسابقة', trip: 'رحلة', meeting: 'لقاء أولياء الأمور', lecture: 'درس', holiday: 'إجازة', other: 'أخرى' }
