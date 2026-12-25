export type UserRole = 'ADMIN' | 'TEACHER' | 'STUDENT';

export interface AuthUser {
  id: number;
  uid: string | null;
  email: string;
  fullName: string;
  role: UserRole;
  status: 'ACTIVE' | 'INACTIVE';
  mobile: string | null;
  avatarUrl: string | null;
  teacherId: number | null;
  studentId: number | null;
}

export interface PreviewOptions {
  teachers: Array<{ id: number; name: string; employeeCode: string }>;
  students: Array<{ id: number; name: string; prn: string; rollNumber: string }>;
}

export interface NotificationItem {
  id: number;
  userId: number | null;
  roleTarget: UserRole | null;
  title: string;
  message: string;
  category: string;
  isRead: boolean;
  createdAt: string;
}

export interface MetaResponse {
  departments: Array<{
    id: number;
    name: string;
    code: string;
    description: string | null;
    headName: string | null;
  }>;
  courses: Array<{
    id: number;
    departmentId: number;
    name: string;
    code: string;
    durationYears: number;
  }>;
  academicYears: Array<{
    id: number;
    label: string;
    isCurrent: boolean;
    startDate: string;
    endDate: string;
  }>;
  semesters: Array<{
    id: number;
    academicYearId: number;
    number: number;
    label: string;
    isActive: boolean;
  }>;
  classes: Array<{
    id: number;
    courseId: number;
    academicYearId: number;
    name: string;
    shortCode: string;
    yearNumber: number;
  }>;
  divisions: Array<{
    id: number;
    classId: number;
    name: string;
    capacity: number;
    classTeacherId: number | null;
  }>;
  subjects: Array<{
    id: number;
    code: string;
    name: string;
    type: 'THEORY' | 'PRACTICAL';
    credits: number;
    classId: number;
    semesterId: number;
  }>;
  teachers: Array<{
    id: number;
    userId: number;
    employeeCode: string;
    designation: string;
    qualification: string | null;
    joiningDate: string | null;
    departmentId: number;
    fullName: string;
    email: string;
    mobile: string | null;
    status: 'ACTIVE' | 'INACTIVE';
  }>;
}
