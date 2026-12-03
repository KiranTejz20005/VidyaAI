'use client';

import { useState } from 'react';
import { Calendar, AlertCircle } from 'lucide-react';
import { Button, Input, Dialog } from '@/design-system';
import { api } from '@/lib/api';
import toast from 'react-hot-toast';

interface RescheduleModalProps {
  isOpen: boolean;
  onClose: () => void;
  assessmentId: string;
  courseTitle: string;
  originalDate: string;
  teacherId: string;
}

export function RescheduleModal({ isOpen, onClose, assessmentId, courseTitle, originalDate, teacherId }: RescheduleModalProps) {
  const [date, setDate] = useState('');
  const [time, setTime] = useState('');
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);

  const charCount = reason.length;
  const isValid = date && time && charCount >= 20 && charCount <= 500;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid) return;

    setLoading(true);
    try {
      const res = await api.post('/student/reschedule', {
        courseId: assessmentId,
        teacherId,
        originalDate,
        preferredDate: new Date(`${date}T${time}`).toISOString(),
        preferredTime: time,
        reason
      });

      if (res.data?.success) {
        toast.success('Reschedule request submitted successfully!');
        onClose();
      } else {
        toast.error(res.data?.error || 'Failed to submit request');
      }
    } catch (err) {
      toast.error('An error occurred while submitting.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Dialog
      open={isOpen}
      onClose={onClose}
      title="Request Reschedule"
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="reschedule-form" loading={loading} disabled={!isValid}>
            Submit Request
          </Button>
        </>
      }
    >
      <form id="reschedule-form" onSubmit={handleSubmit} className="space-y-5">
        <div>
          <span className="block text-sm font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Assessment</span>
          <div className="p-3 rounded-lg text-sm font-medium" style={{ background: 'var(--bg-hover)', color: 'var(--text-secondary)', border: '1px solid var(--border)' }}>
            {courseTitle}
          </div>
        </div>

        <div className="grid grid-cols-2 gap-4">
          <div>
            <span className="block text-sm font-semibold mb-1" style={{ color: 'var(--text-secondary)' }}>Original Date</span>
            <div className="p-3 rounded-lg text-sm flex items-center gap-2" style={{ background: 'var(--bg-hover)', color: 'var(--text-muted)', border: '1px solid var(--border)' }}>
              <Calendar size={16} />
              {new Date(originalDate).toLocaleDateString()}
            </div>
          </div>
          <Input
            label="Preferred Date"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            min={new Date().toISOString().split('T')[0]}
          />
        </div>

        <Input
          label="Preferred Time"
          type="time"
          required
          value={time}
          onChange={(e) => setTime(e.target.value)}
        />

        <div>
          <div className="flex justify-between items-end mb-1">
            <label htmlFor="reschedule-reason" className="block text-sm font-semibold" style={{ color: 'var(--text-secondary)' }}>Reason for Reschedule</label>
            <span className={`text-xs font-medium ${charCount < 20 || charCount > 500 ? 'text-red-500' : 'text-gray-400'}`}>
              {charCount}/500
            </span>
          </div>
          <textarea
            id="reschedule-reason"
            required
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Please explain why you need to reschedule (min 20 characters)..."
            className="w-full p-3 rounded-lg text-sm outline-none transition-colors min-h-[100px] resize-y"
            style={{ border: '1px solid var(--border)', background: 'var(--bg-card)', color: 'var(--text-primary)', fontFamily: 'inherit' }}
          />
          {charCount > 0 && charCount < 20 && (
            <p className="text-red-500 text-xs mt-1 flex items-center gap-1 font-medium">
              <AlertCircle size={12} /> Minimum 20 characters required
            </p>
          )}
        </div>
      </form>
    </Dialog>
  );
}
