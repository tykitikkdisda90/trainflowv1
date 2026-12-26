export interface NotificationPayload {
  to: string;
  applicantName: string;
  courseName: string;
  courseCode: string;
  regCode: string;
  decision: 'APPROVED' | 'REJECTED';
  rejectReason?: string;
  qrToken?: string;
  location?: string;
  startAt?: string;
}

export interface EmailDispatchResult {
  status: 'SENT' | 'PENDING' | 'FAILED';
  error: string;
  sentAt: Date | null;
}

export function isEmailProviderConfigured(): boolean {
  return Boolean(process.env['RESEND_API_KEY']?.trim() && process.env['EMAIL_FROM']?.trim());
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatResendError(status: number, rawBody: string): string {
  let detail = rawBody.slice(0, 180);
  try {
    const parsed = JSON.parse(rawBody) as { message?: string; name?: string };
    if (parsed.message) {
      detail = parsed.message;
    }
  } catch {
    // Keep raw text fallback
  }

  if (status === 401) {
    return `HTTP 401: API Key ของ Resend ไม่ถูกต้องหรือหมดสิทธิ์ (${detail})`;
  }
  if (status === 403) {
    return `HTTP 403: Resend ปฏิเสธการส่ง — หากยังไม่ยืนยันโดเมนจะส่งได้เฉพาะอีเมลเจ้าของบัญชี Resend หรือต้องตั้งค่า EMAIL_FROM ด้วยโดเมนที่ยืนยันแล้ว (${detail})`;
  }
  if (status === 422) {
    return `HTTP 422: รูปแบบอีเมลผู้ส่ง (EMAIL_FROM) หรือผู้รับไม่ถูกต้อง (${detail})`;
  }
  if (status === 429) {
    return `HTTP 429: เกินโควตาการส่งอีเมลของ Resend กรุณารอสักครู่แล้วลองใหม่ (${detail})`;
  }
  return `HTTP ${status}: ${detail}`;
}

export async function dispatchApprovalEmail(
  payload: NotificationPayload,
): Promise<EmailDispatchResult> {
  const apiKey = process.env['RESEND_API_KEY']?.trim();
  const from = process.env['EMAIL_FROM']?.trim();

  if (!apiKey || !from) {
    return {
      status: 'PENDING',
      error: 'ยังไม่ได้ตั้งค่า RESEND_API_KEY / EMAIL_FROM — บันทึกไว้ในคิวรอส่งแล้ว',
      sentAt: null,
    };
  }

  const subject =
    payload.decision === 'APPROVED'
      ? `[อนุมัติแล้ว] ยืนยันการลงทะเบียน ${payload.courseCode}: ${payload.courseName}`
      : `[แจ้งผลการพิจารณา] คำขอลงทะเบียน ${payload.courseCode}: ${payload.regCode}`;

  const bodyHtml =
    payload.decision === 'APPROVED'
      ? `
        <div style="font-family:sans-serif;color:#0f172a;line-height:1.6;">
          <h2 style="margin:0 0 12px;">ยืนยันการอนุมัติเข้าอบรม</h2>
          <p>เรียนคุณ ${escapeHtml(payload.applicantName)}</p>
          <p>คำขอลงทะเบียนรหัส <strong>${escapeHtml(payload.regCode)}</strong> สำหรับหลักสูตร <strong>${escapeHtml(payload.courseName)} (${escapeHtml(payload.courseCode)})</strong> ได้รับการอนุมัติเรียบร้อยแล้ว</p>
          <p>สถานที่: ${escapeHtml(payload.location || '—')}<br/>
          กำหนดการ: ${escapeHtml(payload.startAt || '—')}<br/>
          รหัสเช็กอิน (QR Token): <code>${escapeHtml(payload.qrToken || '—')}</code></p>
        </div>
      `
      : `
        <div style="font-family:sans-serif;color:#0f172a;line-height:1.6;">
          <h2 style="margin:0 0 12px;">แจ้งผลการพิจารณาคำขอลงทะเบียน</h2>
          <p>เรียนคุณ ${escapeHtml(payload.applicantName)}</p>
          <p>คำขอลงทะเบียนรหัส <strong>${escapeHtml(payload.regCode)}</strong> สำหรับหลักสูตร <strong>${escapeHtml(payload.courseName)}</strong> ไม่ได้รับการอนุมัติ</p>
          <p>เหตุผล: ${escapeHtml(payload.rejectReason || '—')}</p>
        </div>
      `;

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject,
        html: bodyHtml,
      }),
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      const formatted = formatResendError(response.status, errText);
      console.error('Resend email dispatch failed:', formatted);
      return {
        status: 'FAILED',
        error: formatted.slice(0, 320),
        sentAt: null,
      };
    }

    return {
      status: 'SENT',
      error: '',
      sentAt: new Date(),
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network error';
    console.error('Email dispatch network error:', message);
    return {
      status: 'FAILED',
      error: message.slice(0, 240),
      sentAt: null,
    };
  }
}
