'use client';

import { createClient } from '@supabase/supabase-js';

type UploadResponse = {
    provider?: string;
    bucket?: string;
    path?: string;
    token?: string;
    uploadUrl?: string;
    publicUrl?: string;
    error?: string;
};

let supabaseClient: ReturnType<typeof createClient> | undefined;

function getSupabaseClient() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

    if (!url || !publishableKey) {
        throw new Error('Supabase uploads require NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.');
    }

    supabaseClient ??= createClient(url, publishableKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
        },
    });

    return supabaseClient;
}

export async function uploadMediaFile(file: File): Promise<string> {
    const contentType = file.type || 'image/jpeg';
    const response = await fetch('/api/uploads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, contentType }),
    });
    const uploadData = await response.json().catch(() => null) as UploadResponse | null;

    if (uploadData?.provider === 'supabase') {
        if (!response.ok || !uploadData.bucket || !uploadData.path || !uploadData.token || !uploadData.publicUrl) {
            throw new Error(uploadData.error || 'Failed to prepare the Supabase upload.');
        }

        const { error } = await getSupabaseClient()
            .storage
            .from(uploadData.bucket)
            .uploadToSignedUrl(uploadData.path, uploadData.token, file, { contentType });

        if (error) {
            throw error;
        }

        return uploadData.publicUrl;
    }

    if (response.ok && uploadData?.uploadUrl && uploadData.publicUrl) {
        const uploadResponse = await fetch(uploadData.uploadUrl, {
            method: 'PUT',
            headers: { 'Content-Type': contentType },
            body: file,
        });

        if (!uploadResponse.ok) {
            throw new Error(`Upload failed with status ${uploadResponse.status}.`);
        }

        return uploadData.publicUrl;
    }

    if (uploadData?.provider && uploadData.provider !== 's3') {
        throw new Error(uploadData.error || `Unsupported media storage provider: ${uploadData.provider}`);
    }

    const formData = new FormData();
    formData.append('file', file);
    const fallbackResponse = await fetch('/api/uploads', { method: 'POST', body: formData });
    const fallbackData = await fallbackResponse.json().catch(() => null) as UploadResponse | null;

    if (!fallbackResponse.ok || !fallbackData?.publicUrl) {
        throw new Error(fallbackData?.error || 'File upload failed.');
    }

    return fallbackData.publicUrl;
}
