import {
  Appointment,
  ReceptionEntry,
  UserAccount,
  SystemSettings,
} from '../types/appointment';
import { getAccessToken } from './firebaseAuth';

// Sheet 1: LichDatHen headers (18 columns — includes cancelReason)
export const APPOINTMENT_HEADERS = [
  'Mã Hẹn (ID)',
  'Ngày Hẹn',
  'Giờ Hẹn',
  'Biển Số',
  'Khách Hàng',
  'Số Điện Thoại',
  'Khoang Hẹn',
  'Loại Hình',
  'Nội Dung Hẹn',
  'Cố Vấn',
  'Nhân Viên Hẹn',
  'Trạng Thái',
  'Ưu Tiên',
  'Khu Vực',
  'Thời Lượng (phút)',
  'Màu Thẻ',
  'ID Khoang',
  'Lý Do Hủy',
];

// Sheet 2: TiepNhanLeTan headers (24 columns — full operational & KPI timestamps)
export const RECEPTION_HEADERS = [
  'Mã Tiếp Nhận (ID)',
  'Biển Số',
  'Có Hẹn',
  'Giờ Hẹn',
  'Số Thẻ (Tag)',
  'Số Thẻ (Chờ)',
  'Cố Vấn Tiếp Nhận',
  'Cố Vấn Đề Xuất',
  'Loại Hình LHSC',
  'Tên Khách Hàng',
  'Số Điện Thoại',
  'Ngày Vào',
  'Giờ Vào',
  'Trạng Thái',
  'Ký Hiệu Huy Hiệu',
  'Nội Dung Hẹn',
  'Hẹn Giao Xe',
  'Rửa Xe',
  'Khách Chờ',
  'Ghi Chú',
  'Mã Hẹn Liên Kết',
  'Giờ Chuyển CV',
  'Giờ Tiếp Nhận',
  'Giờ Giao Xe',
];

// Sheet 3: TaiKhoanNguoiDung headers (Google Auth Allowlist — NO passwords stored)
export const USER_HEADERS = [
  'Mã Tài Khoản',
  'Email Google',
  'Mã Nhân Viên',
  'Họ và Tên',
  'Mã Vị Trí (Role)',
  'Chức Danh',
  'Cố Vấn Liên Kết',
  'Số Điện Thoại',
  'Bộ Phận',
  'Trạng Thái Hoạt Động',
  'Quyền Hạn (JSON)',
  'Ngày Tạo',
];

// Sheet 4: CauHinhHeThong headers
export const CONFIG_HEADERS = [
  'Mã Cấu Hình (Key)',
  'Giá Trị (Value)',
  'Mô Tả Chi Tiết',
];

export const SHEET_NAMES = {
  APPOINTMENTS: 'LichDatHen',
  RECEPTION: 'TiepNhanLeTan',
  USERS: 'TaiKhoanNguoiDung',
  CONFIG: 'CauHinhHeThong',
} as const;

function formatIsoToVn(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Creates a complete Google Spreadsheet with 4 dedicated backup sheets configured.
 */
export async function createCompleteDatabaseSpreadsheet(
  title: string = 'Sao Lưu CSDL Xưởng Dịch Vụ Ô Tô'
): Promise<{ id: string; url: string }> {
  const token = await getAccessToken();
  if (!token) throw new Error('Chưa đăng nhập Google hoặc phiên làm việc đã hết hạn');

  const res = await fetch('https://sheets.googleapis.com/v4/spreadsheets', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      properties: {
        title,
      },
      sheets: [
        {
          properties: {
            title: SHEET_NAMES.APPOINTMENTS,
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: SHEET_NAMES.RECEPTION,
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: SHEET_NAMES.USERS,
            gridProperties: { frozenRowCount: 1 },
          },
        },
        {
          properties: {
            title: SHEET_NAMES.CONFIG,
            gridProperties: { frozenRowCount: 1 },
          },
        },
      ],
    }),
  });

  if (!res.ok) {
    const errorData = await res.json().catch(() => ({}));
    throw new Error(errorData.error?.message || 'Không thể tạo bảng tính Google Sheets mới');
  }

  const data = await res.json();
  const spreadsheetId = data.spreadsheetId;

  // Initialize all headers using single-cell anchor writes with RAW mode
  await Promise.all([
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.APPOINTMENTS}!A1`, [APPOINTMENT_HEADERS]),
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.RECEPTION}!A1`, [RECEPTION_HEADERS]),
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.USERS}!A1`, [USER_HEADERS]),
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.CONFIG}!A1`, [CONFIG_HEADERS]),
  ]);

  return {
    id: spreadsheetId,
    url: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

/**
 * Ensures an existing spreadsheet contains all 4 required backup sheets, adding any missing ones.
 */
export async function ensureSpreadsheetStructure(spreadsheetId: string): Promise<string[]> {
  const token = await getAccessToken();
  if (!token) throw new Error('Chưa đăng nhập Google hoặc phiên làm việc đã hết hạn');

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties`,
    {
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || 'Không thể truy cập Google Sheet');
  }

  const data = await res.json();
  const existingTitles: string[] = (data.sheets || []).map((s: any) => s.properties?.title);

  const missingSheets: string[] = [];
  if (!existingTitles.includes(SHEET_NAMES.APPOINTMENTS)) missingSheets.push(SHEET_NAMES.APPOINTMENTS);
  if (!existingTitles.includes(SHEET_NAMES.RECEPTION)) missingSheets.push(SHEET_NAMES.RECEPTION);
  if (!existingTitles.includes(SHEET_NAMES.USERS)) missingSheets.push(SHEET_NAMES.USERS);
  if (!existingTitles.includes(SHEET_NAMES.CONFIG)) missingSheets.push(SHEET_NAMES.CONFIG);

  if (missingSheets.length > 0) {
    const requests = missingSheets.map((title) => ({
      addSheet: {
        properties: {
          title,
          gridProperties: { frozenRowCount: 1 },
        },
      },
    }));

    const batchRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ requests }),
      }
    );

    if (!batchRes.ok) {
      const err = await batchRes.json().catch(() => ({}));
      throw new Error(err.error?.message || 'Không thể bổ sung cấu trúc sheet sao lưu');
    }

    const headerPromises: Promise<unknown>[] = [];
    if (missingSheets.includes(SHEET_NAMES.APPOINTMENTS)) {
      headerPromises.push(
        writeSheetValues(spreadsheetId, `${SHEET_NAMES.APPOINTMENTS}!A1`, [APPOINTMENT_HEADERS])
      );
    }
    if (missingSheets.includes(SHEET_NAMES.RECEPTION)) {
      headerPromises.push(
        writeSheetValues(spreadsheetId, `${SHEET_NAMES.RECEPTION}!A1`, [RECEPTION_HEADERS])
      );
    }
    if (missingSheets.includes(SHEET_NAMES.USERS)) {
      headerPromises.push(
        writeSheetValues(spreadsheetId, `${SHEET_NAMES.USERS}!A1`, [USER_HEADERS])
      );
    }
    if (missingSheets.includes(SHEET_NAMES.CONFIG)) {
      headerPromises.push(
        writeSheetValues(spreadsheetId, `${SHEET_NAMES.CONFIG}!A1`, [CONFIG_HEADERS])
      );
    }
    await Promise.all(headerPromises);
  }

  return missingSheets;
}

/**
 * Low-level write values helper.
 * Uses valueInputOption=RAW so Vietnamese phone leading zeros are preserved verbatim,
 * formula injection (=, +, -, @) is impossible, and single-cell anchors (SheetName!A1)
 * automatically expand past 1,000 rows without failing or truncating.
 */
async function writeSheetValues(spreadsheetId: string, range: string, values: (string | number)[][]) {
  const token = await getAccessToken();
  if (!token) throw new Error('Chưa đăng nhập Google hoặc phiên làm việc đã hết hạn');

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=RAW`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ values }),
    }
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Lỗi khi ghi vùng ${range}`);
  }
  return res.json();
}

/**
 * Unbounded clear of all rows below the header (e.g. A2:Z), leaving zero stale ghost rows
 * even when previous exports exceeded 1,000 rows.
 */
async function clearSheetRows(spreadsheetId: string, range: string) {
  const token = await getAccessToken();
  if (!token) throw new Error('Chưa đăng nhập Google hoặc phiên làm việc đã hết hạn');

  const res = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(range)}:clear`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    }
  );

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error?.message || `Lỗi khi làm sạch vùng ${range}`);
  }
}

/**
 * 1-WAY BACKUP EXPORT (Firestore -> Google Sheets):
 * Writes untruncated Appointments, Reception (with full KPI timestamps), Users (if provided),
 * and Workshop/Backup metadata to Google Sheets. Never reads from Sheets back into Firestore.
 */
export async function exportAllToGoogleSheets(
  spreadsheetId: string,
  payload: {
    appointments: Appointment[];
    receptionEntries: ReceptionEntry[];
    userAccounts: UserAccount[];
    settings?: Partial<SystemSettings>;
    scopeLabel?: string;
    autoBackupMinutes?: number;
  }
): Promise<{ appointmentsCount: number; receptionCount: number; usersCount: number }> {
  await ensureSpreadsheetStructure(spreadsheetId);

  // 1. Appointments rows (18 cols)
  const appointmentRows: (string | number)[][] = payload.appointments.map((apt) => [
    apt.id || '',
    apt.appointmentDate || '',
    apt.appointmentTime || '',
    apt.licensePlate || '',
    apt.customerName || '',
    apt.phoneNumber || '',
    apt.bayName || apt.bayId || '',
    (apt.serviceTypes || []).join(', '),
    apt.content || '',
    apt.advisorName || '',
    apt.bookingStaff || '',
    apt.status || '',
    apt.priority || '',
    apt.location || '',
    apt.durationMinutes || 30,
    apt.cardColor || 'purple',
    apt.bayId || '',
    apt.cancelReason || '',
  ]);

  // 2. Reception rows (24 cols with full operational & KPI timestamps)
  const receptionRows: (string | number)[][] = payload.receptionEntries.map((rec) => [
    rec.id || '',
    rec.licensePlate || '',
    rec.hasAppointment ? 'Có' : 'Không',
    rec.appointmentTime || '',
    rec.cardTicketNumber || '',
    rec.cardSlotCode || '',
    rec.advisorName || '',
    rec.suggestedAdvisorName || '',
    (rec.serviceTypes || []).join(', '),
    rec.customerName || '',
    rec.phoneNumber || '',
    rec.checkInDate || '',
    rec.checkInTime || '',
    rec.status || '',
    rec.badgeType || '',
    rec.appointmentContent || '',
    rec.deliveryDate || '',
    rec.carWash || '',
    rec.customerWaiting || '',
    rec.notes || '',
    rec.appointmentId || '',
    formatIsoToVn(rec.assignedAt),
    formatIsoToVn(rec.receivedAt),
    formatIsoToVn(rec.deliveredAt),
  ]);

  // 3. User accounts rows (Google Auth Allowlist — no passwords)
  const userRows: (string | number)[][] = payload.userAccounts.map((user) => [
    user.id || '',
    user.email || '',
    user.employeeCode || '',
    user.fullName || '',
    user.role || '',
    user.roleTitle || '',
    user.assignedAdvisorName || '',
    user.phone || '',
    user.department || '',
    user.isActive ? 'Hoạt động' : 'Tạm khóa',
    JSON.stringify(user.permissions || {}),
    user.createdAt || '',
  ]);

  // 4. Configuration & backup audit metadata rows
  const settings = payload.settings || {};
  const configRows: (string | number)[][] = [
    ['backupMode', '1-Chiều (Firestore -> Google Sheets)', 'Chế độ sao lưu chuẩn — không ghi ngược vào hệ thống'],
    ['backupScope', payload.scopeLabel || '90 ngày gần nhất', 'Phạm vi dữ liệu đã sao lưu'],
    ['workshopName', settings.workshopName || 'Toyota Vũng Tàu', 'Tên xưởng dịch vụ'],
    ['branchName', settings.branchName || 'Phòng dịch vụ', 'Bộ phận / Chi nhánh'],
    ['phoneNumber', settings.phoneNumber || '0903123456', 'Hotline hỗ trợ'],
    ['address', settings.address || '', 'Địa chỉ xưởng dịch vụ'],
    [
      'autoBackupMinutes',
      payload.autoBackupMinutes ? `${payload.autoBackupMinutes} phút` : 'Thủ công',
      'Chu kỳ sao lưu tự động 1 chiều',
    ],
    ['lastExportAt', formatIsoToVn(new Date().toISOString()), 'Thời điểm sao lưu gần nhất'],
    ['totalAppointments', String(payload.appointments.length), 'Tổng số lịch hẹn đã sao lưu'],
    ['totalReception', String(payload.receptionEntries.length), 'Tổng số lượt tiếp nhận đã sao lưu'],
    ['totalUsers', String(payload.userAccounts.length), 'Tổng số tài khoản nhân sự đã sao lưu'],
  ];

  // Unbounded clear below header row (prevents ghost rows beyond row 1,000)
  // Note: Only clear & overwrite Sheet 3 (TaiKhoanNguoiDung) when staff list is included (Manager),
  // so non-manager backup accounts never wipe the staff sheet.
  const clearTasks: Promise<void>[] = [
    clearSheetRows(spreadsheetId, `${SHEET_NAMES.APPOINTMENTS}!A2:Z`),
    clearSheetRows(spreadsheetId, `${SHEET_NAMES.RECEPTION}!A2:Z`),
    clearSheetRows(spreadsheetId, `${SHEET_NAMES.CONFIG}!A2:Z`),
  ];
  if (userRows.length > 0) {
    clearTasks.push(clearSheetRows(spreadsheetId, `${SHEET_NAMES.USERS}!A2:Z`));
  }
  await Promise.all(clearTasks);

  // Single-cell anchor writes automatically expand grid rows past 1,000
  const writeTasks: Promise<unknown>[] = [
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.APPOINTMENTS}!A1`, [
      APPOINTMENT_HEADERS,
      ...appointmentRows,
    ]),
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.RECEPTION}!A1`, [
      RECEPTION_HEADERS,
      ...receptionRows,
    ]),
    writeSheetValues(spreadsheetId, `${SHEET_NAMES.CONFIG}!A1`, [
      CONFIG_HEADERS,
      ...configRows,
    ]),
  ];
  if (userRows.length > 0) {
    writeTasks.push(
      writeSheetValues(spreadsheetId, `${SHEET_NAMES.USERS}!A1`, [
        USER_HEADERS,
        ...userRows,
      ])
    );
  }
  await Promise.all(writeTasks);

  return {
    appointmentsCount: appointmentRows.length,
    receptionCount: receptionRows.length,
    usersCount: userRows.length,
  };
}
