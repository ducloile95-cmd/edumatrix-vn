import { useState } from "react";
import { FileUp, Plus } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { StudentForm } from "@/features/students/components/StudentForm";
import { StudentImportModal } from "@/features/students/components/StudentImportModal";
import { StudentsList } from "@/features/students/components/StudentsList";
import { USER_ROLES } from "@/constants/roles";
import { useAuth } from "@/features/auth/hooks/useAuth";

export default function StudentsPage() {
  const { role } = useAuth();
  const isAdmin = role === USER_ROLES.ADMIN;
  const canCreateStudent = isAdmin || role === USER_ROLES.TEACHER;
  const [open, setOpen] = useState(() => canCreateStudent && new URLSearchParams(window.location.search).get("create") === "student");
  const [importOpen, setImportOpen] = useState(false);

  return (
    <>
      {canCreateStudent && (
        <PageHeader actions={(
          <>
            {isAdmin && <Button icon={<FileUp size={17} />} onClick={() => setImportOpen(true)}>Nhập từ Excel</Button>}
            <Button variant="primary" icon={<Plus size={17} />} onClick={() => setOpen(true)}>Thêm học sinh</Button>
          </>
        )} />
      )}
      <StudentsList />

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        title="Thêm học sinh"
        description="Nhập thông tin cơ bản, phụ huynh liên kết và đăng ký lớp học."
      >
        <StudentForm onDone={() => setOpen(false)} />
      </Modal>
      {isAdmin && <StudentImportModal open={importOpen} onClose={() => setImportOpen(false)} />}
    </>
  );
}
