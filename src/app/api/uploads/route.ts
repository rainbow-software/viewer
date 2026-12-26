import { NextResponse } from 'next/server';
import { getPresignedUploadUrl } from '@/lib/s3';
import { getSession } from '@/lib/auth';
import { getSupabaseStorage, sanitizeStorageFileName } from '@/lib/supabase-storage';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'fs/promises';
import { join } from 'path';

export async function POST(request: Request) {
    const provider = process.env.MEDIA_STORAGE_PROVIDER || 's3';

    try {
        if (provider !== 's3' && provider !== 'supabase') {
            return NextResponse.json(
                { provider, error: `Unsupported media storage provider: ${provider}` },
                { status: 500 }
            );
        }

        // We might be receiving JSON (presigned URL request for S3)
        // OR we might be receiving FormData (local upload fallback)
        const contentTypeHeader = request.headers.get('content-type') || '';

        if (contentTypeHeader.includes('multipart/form-data')) {
            if (provider === 'supabase') {
                return NextResponse.json(
                    { provider, error: 'Supabase uploads must use the signed upload flow.' },
                    { status: 400 }
                );
            }

            // --- LOCAL FILE UPLOAD FALLBACK ---
            const formData = await request.formData();
            const file = formData.get('file') as File | null;

            if (!file) {
                return NextResponse.json({ error: 'File is required.' }, { status: 400 });
            }

            const bytes = await file.arrayBuffer();
            const buffer = Buffer.from(bytes);

            const fileName = `${Date.now()}-${file.name.replace(/\s+/g, '-')}`;
            const uploadDir = join(process.cwd(), 'public', 'uploads');
            const filePath = join(uploadDir, fileName);

            // We assume public/uploads exists, let's write to it
            try {
                await writeFile(filePath, buffer);
            } catch (fsError: any) {
                // If directory doesn't exist, create it and try again
                if (fsError.code === 'ENOENT') {
                    const { mkdir } = await import('fs/promises');
                    await mkdir(uploadDir, { recursive: true });
                    await writeFile(filePath, buffer);
                } else {
                    throw fsError;
                }
            }

            return NextResponse.json({ publicUrl: `/uploads/${fileName}` });
        } else {
            // --- CLOUD STORAGE UPLOAD URL GENERATION ---
            const body = await request.json();
            const { fileName, contentType } = body;

            if (typeof fileName !== 'string' || !fileName || typeof contentType !== 'string' || !contentType) {
                return NextResponse.json(
                    { provider, error: 'fileName and contentType are required.' },
                    { status: 400 }
                );
            }

            if (provider === 'supabase') {
                const user = await getSession();
                if (!user) {
                    return NextResponse.json({ provider, error: 'Authentication required.' }, { status: 401 });
                }

                if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
                    return NextResponse.json(
                        { provider, error: 'Only image and video uploads are supported.' },
                        { status: 400 }
                    );
                }

                const { client, bucket } = getSupabaseStorage();
                const safeFileName = sanitizeStorageFileName(fileName);
                const path = `${user.id}/${randomUUID()}-${safeFileName}`;
                const storage = client.storage.from(bucket);
                const { data, error } = await storage.createSignedUploadUrl(path);

                if (error) {
                    throw error;
                }

                return NextResponse.json({
                    provider,
                    bucket,
                    path: data.path,
                    token: data.token,
                    publicUrl: storage.getPublicUrl(data.path).data.publicUrl,
                });
            }

            const { url, key } = await getPresignedUploadUrl(fileName, contentType);

            const bucket = process.env.AWS_S3_BUCKET_NAME || 'viewer-media';
            const region = process.env.AWS_REGION || 'us-east-1';
            let publicUrl = '';
            if (process.env.CDN_DOMAIN) {
                publicUrl = `${process.env.CDN_DOMAIN.replace(/\/$/, '')}/${key}`;
            } else {
                publicUrl = `https://${bucket}.s3.${region}.amazonaws.com/${key}`;
            }

            return NextResponse.json({ provider, uploadUrl: url, key, publicUrl });
        }
    } catch (err) {
        console.error('Upload URL error:', err);
        return NextResponse.json(
            { provider, error: 'Failed to create upload URL or upload file.' },
            { status: 500 }
        );
    }
}

export async function GET() {
    return NextResponse.json({ info: 'POST fileName & contentType to request a media upload URL' });
}
