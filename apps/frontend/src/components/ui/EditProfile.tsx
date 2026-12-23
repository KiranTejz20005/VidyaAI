'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Pencil, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { Dialog } from '@/design-system/Dialog';
import { Button } from '@/design-system/Button';
import { Input } from '@/design-system/Input';
import { Select } from '@/design-system/Select';
import { Avatar, AvatarImage, AvatarFallback } from '@/components/base-ui/avatar';
import {
  PRESET_AVATARS,
  getDefaultAvatarByGender,
  DEFAULT_MALE_AVATAR,
  DEFAULT_FEMALE_AVATAR,
} from '@/config/avatars.config';

const GENDER_OPTIONS = [
    { value: 'male', label: 'Male (Default Avatar: Alex)' },
    { value: 'female', label: 'Female (Default Avatar: Olivia)' },
    { value: 'other', label: 'Other / prefer not to say' },
];

const TIMEZONE_OPTIONS = [{ value: '', label: 'Not set' }].concat(['GMT-8', 'GMT-5', 'GMT+0', 'GMT+1', 'GMT+5:30', 'GMT+5', 'GMT+8'].map((tz) => ({ value: tz, label: tz })));

const MAX_AVATAR_BYTES = 350 * 1024;

export interface ProfileData {
    fullName: string;
    email: string;
    gender: 'male' | 'female' | 'other';
    timezone: string;
    role: string;
    avatarUrl: string;
    lastUpdated: string;
    /** Only filled in, and only needed, when the email address changes. */
    currentPassword?: string;
}

interface EditProfileProps {
    isOpen: boolean;
    onClose: () => void;
    initialData: ProfileData;
    onSave: (data: ProfileData) => void;
}

export const EditProfile: React.FC<EditProfileProps> = ({
    isOpen,
    onClose,
    initialData,
    onSave
}) => {
    const [formData, setFormData] = useState<ProfileData>(initialData);
    const [showPresetPicker, setShowPresetPicker] = useState(false);
    const fileInputRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        if (isOpen) {
            requestAnimationFrame(() => {
                setFormData(initialData);
                setShowPresetPicker(false);
            });
        }
    }, [isOpen, initialData]);

    const handleFieldChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const { name, value } = e.target;
        setFormData((prev) => ({ ...prev, [name]: value }));
    };

    const handleGenderChange = (newGender: ProfileData['gender']) => {
        setFormData((prev) => {
            const isUsingDefaultAvatar =
              !prev.avatarUrl ||
              prev.avatarUrl === DEFAULT_MALE_AVATAR ||
              prev.avatarUrl === DEFAULT_FEMALE_AVATAR ||
              PRESET_AVATARS.some((p) => p.url === prev.avatarUrl);
            return {
                ...prev,
                gender: newGender,
                avatarUrl: isUsingDefaultAvatar ? getDefaultAvatarByGender(newGender) : prev.avatarUrl,
            };
        });
    };

    const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        // The server stores the picture inline and refuses anything above 500,000 characters.
        if (file.size > MAX_AVATAR_BYTES) {
            toast.error('Choose a picture smaller than 350 KB.');
            return;
        }
        const reader = new FileReader();
        reader.onload = (event) => {
            if (event.target?.result) {
                setFormData((prev) => ({ ...prev, avatarUrl: event.target!.result as string }));
            }
        };
        reader.readAsDataURL(file);
    };

    const getInitials = (name: string) =>
        name
            .split(/\s+/)
            .map((word) => word.slice(0, 1))
            .join('')
            .toUpperCase()
            .slice(0, 2);

    return (
        <Dialog
            open={isOpen}
            onClose={onClose}
            title="Edit your profile"
            size="lg"
            footer={
                <div className="flex w-full flex-col-reverse items-center justify-between gap-4 sm:flex-row">
                    <span className="text-[13px] text-(--text-muted)">
                        Last updated: <span className="font-medium">{formData.lastUpdated || 'Never'}</span>
                    </span>
                    <div className="flex w-full gap-3 sm:w-auto">
                        <Button variant="secondary" onClick={onClose} style={{ flex: 1 }}>
                            Cancel
                        </Button>
                        <Button variant="primary" onClick={() => onSave(formData)} style={{ flex: 1 }}>
                            Save changes
                        </Button>
                    </div>
                </div>
            }
        >
            {/* Hidden file input for custom avatar editing */}
            <input
                type="file"
                ref={fileInputRef}
                accept="image/*"
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
                onChange={handleAvatarChange}
            />

            <div className="flex flex-col gap-6 md:flex-row">
                {/* Form Section */}
                <div className="flex flex-1 flex-col gap-4">
                    <Input
                        label="Full name"
                        name="fullName"
                        value={formData.fullName}
                        onChange={handleFieldChange}
                        autoComplete="name"
                    />
                    <Input
                        label="Email"
                        name="email"
                        type="email"
                        value={formData.email}
                        onChange={handleFieldChange}
                        autoComplete="email"
                    />
                    {formData.email !== initialData.email && (
                        <Input
                            label="Current password (needed to change your email)"
                            name="currentPassword"
                            type="password"
                            value={formData.currentPassword ?? ''}
                            onChange={handleFieldChange}
                            autoComplete="current-password"
                        />
                    )}
                    <div className="flex flex-col gap-4 sm:flex-row">
                        <div className="flex-1">
                            <Select
                                label="Gender"
                                value={formData.gender}
                                onChange={(e) => handleGenderChange(e.target.value as ProfileData['gender'])}
                                options={GENDER_OPTIONS}
                            />
                        </div>
                        <div className="flex-1">
                            <Select
                                label="Timezone"
                                value={formData.timezone}
                                onChange={(e) => setFormData((prev) => ({ ...prev, timezone: e.target.value }))}
                                options={TIMEZONE_OPTIONS}
                            />
                        </div>
                    </div>
                    <Input label="Role" name="role" value={formData.role} readOnly disabled />
                </div>

                {/* Divider */}
                <div className="h-px w-full border-t border-dashed border-(--border) md:h-auto md:w-px md:border-t-0 md:border-l" />

                {/* Preview & Preset Avatar Grid Section */}
                <div className="flex flex-1 flex-col items-center justify-center">
                    <span className="mb-3 text-[14px] font-medium text-(--text-secondary)">Preview</span>

                    <div className="relative mb-3">
                        <Avatar className="h-28 w-28 shadow-sm ring-2 ring-(--border)">
                            <AvatarImage src={formData.avatarUrl} alt={formData.fullName} />
                            <AvatarFallback className="bg-(--brand) text-2xl font-bold text-white">
                                {getInitials(formData.fullName || 'User')}
                            </AvatarFallback>
                        </Avatar>
                        <button
                            type="button"
                            aria-label="Choose avatar"
                            aria-expanded={showPresetPicker}
                            onClick={() => setShowPresetPicker(!showPresetPicker)}
                            className="ds-press ds-focus absolute right-0 bottom-0 cursor-pointer rounded-full border border-(--border) bg-(--bg-card) p-2 text-(--text-secondary) shadow-md"
                        >
                            <Pencil size={18} aria-hidden="true" />
                        </button>
                    </div>

                    <h3 className="text-center text-[17px] font-bold text-(--text-primary)">{formData.fullName || 'Your Name'}</h3>
                    <p className="mb-3 text-center text-[13px] text-(--text-secondary)">{formData.role || 'Role'}</p>

                    {/* Choose Avatar Presets */}
                    <div className="mt-1 w-full">
                        <div className="mb-2 flex items-center justify-between">
                            <span className="text-[12px] font-bold text-(--text-secondary)">Choose Preset Avatar</span>
                            <Button variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()} style={{ color: 'var(--brand)' }}>
                                Upload Custom
                            </Button>
                        </div>

                        <div className="flex items-center justify-center gap-3 rounded-xl border border-(--border) bg-(--bg-hover) p-2.5">
                            {PRESET_AVATARS.map((preset) => {
                                const isSelected = formData.avatarUrl === preset.url;
                                return (
                                    <button
                                        key={preset.id}
                                        type="button"
                                        title={`${preset.name} (${preset.gender})`}
                                        aria-label={`Use avatar ${preset.name}`}
                                        aria-pressed={isSelected}
                                        onClick={() => setFormData((prev) => ({ ...prev, avatarUrl: preset.url }))}
                                        className={`ds-focus relative cursor-pointer rounded-full p-0.5 transition-[transform,opacity] duration-150 motion-reduce:transition-none ${
                                            isSelected ? 'scale-110 ring-2 ring-emerald-500' : 'opacity-80 hover:scale-105 hover:opacity-100'
                                        }`}
                                    >
                                        <Avatar className="h-10 w-10">
                                            <AvatarImage src={preset.url} alt={preset.name} />
                                            <AvatarFallback className="text-[11px]">{getInitials(preset.name)}</AvatarFallback>
                                        </Avatar>
                                        {isSelected && (
                                            <div className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white shadow-xs">
                                                <Check size={10} aria-hidden="true" />
                                            </div>
                                        )}
                                    </button>
                                );
                            })}
                        </div>
                    </div>
                </div>
            </div>
        </Dialog>
    );
};
