import { Loader2 } from "lucide-react";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  message: string;
  warnings?: string[];
  loading?: boolean;
  busy?: boolean;
  onConfirm: () => void;
}

/** Shared "are you sure" dialog for deleting a guardian, student or staff member. */
export function DeleteConfirmDialog({ open, onOpenChange, title, message, warnings = [], loading, busy, onConfirm }: Props) {
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{loading ? "Checking linked records…" : message}</AlertDialogDescription>
        </AlertDialogHeader>
        {!loading && warnings.length > 0 && (
          <div className="rounded-md border border-warning/40 bg-warning/10 px-3 py-2 space-y-1">
            {warnings.map((w) => <p key={w} className="text-sm text-foreground">{w}</p>)}
          </div>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <AlertDialogAction
            disabled={busy || loading}
            onClick={(e) => { e.preventDefault(); onConfirm(); }}
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
          >
            {busy && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export default DeleteConfirmDialog;
