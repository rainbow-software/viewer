import { createClient } from '@supabase/supabase-js';
import { randomUUID } from 'node:crypto';

export const sanitizeStorageFileName = (fileName: string) => {
    const leafName = fileName.split(/[\\/]/).pop() || 'upload';
    return leafName.replace(/[^a-zA-Z0-9._-]/g, '-').replace(/^\.+/, '').slice(0, 120) || 'upload';
};

export function getSupabaseStorage() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const secretKey = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    const bucket = process.env.SUPABASE_STORAGE_BUCKET;

    if (!url || !secretKey || !bucket) {
        throw new Error(
            'Supabase Storage requires NEXT_PUBLIC_SUPABASE_URL, SUPABASE_STORAGE_BUCKET, and SUPABASE_SECRET_KEY (or SUPABASE_SERVICE_ROLE_KEY).'
        );
    }

    const client = createClient(url, secretKey, {
        auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
        },
    });

    return { client, bucket };
}

export async function uploadToSupabaseStorage(fileBuffer: Buffer, fileName: string, contentType: string): Promise<string> {
    const { client, bucket } = getSupabaseStorage();
    const path = `uploads/${randomUUID()}-${sanitizeStorageFileName(fileName)}`;
    const storage = client.storage.from(bucket);
    const { error } = await storage.upload(path, fileBuffer, { contentType, upsert: false });

    if (error) {
        throw error;
    }

    return storage.getPublicUrl(path).data.publicUrl;
}
