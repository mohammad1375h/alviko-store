// ALVIKO Product Image Upload System
const encoder = new TextEncoder();

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "no-store" }
  });
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const item = cookies.split(";").map(x => x.trim())
    .find(x => x.startsWith(name + "="));
  return item ? item.slice(name.length + 1) : null;
}

async function isAdmin(request, env) {
  if (!env.ADMIN_PASSWORD) return false;
  const token = getCookie(request, "zino_admin");
  if (!token) return false;

  try {
    const parts = token.split(".");
    if (parts.length !== 2) return false;

    const issued = Number(parts[0]);
    const age = Date.now() - issued;
    if (!Number.isFinite(issued) || age < 0 || age > 43200000) return false;

    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(env.ADMIN_PASSWORD),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const signature = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = signature.padEnd(Math.ceil(signature.length / 4) * 4, "=");
    const binary = Uint8Array.from(atob(padded), c => c.charCodeAt(0));

    return await crypto.subtle.verify(
      "HMAC", key, binary, encoder.encode(parts[0])
    );
  } catch {
    return false;
  }
}

function toBase64(bytes) {
  let binary = "";
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(i, i + chunkSize)
    );
  }

  return btoa(binary);
}

export async function onRequestPost({ request, env }) {
  if (!(await isAdmin(request, env))) {
    return json({
      success: false,
      error: "برای آپلود باید وارد مدیریت شوید."
    }, 401);
  }

  if (!env.GITHUB_TOKEN) {
    return json({
      success: false,
      error: "کلید دسترسی GitHub در Cloudflare تنظیم نشده است."
    }, 500);
  }

  try {
    const form = await request.formData();
    const file = form.get("file");

    if (!file || typeof file.arrayBuffer !== "function") {
      return json({
        success: false,
        error: "لطفاً یک تصویر انتخاب کنید."
      }, 400);
    }

    const allowedTypes = {
      "image/jpeg": "jpg",
      "image/png": "png",
      "image/webp": "webp",
      "image/gif": "gif"
    };

    const extension = allowedTypes[file.type];

    if (!extension) {
      return json({
        success: false,
        error: "فرمت مجاز: JPG، PNG، WEBP و GIF."
      }, 400);
    }

    if (file.size <= 0 || file.size > 4 * 1024 * 1024) {
      return json({
        success: false,
        error: "حجم تصویر باید کمتر از ۴ مگابایت باشد."
      }, 400);
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    const filename =
      `product-${Date.now()}-${crypto.randomUUID().slice(0, 8)}.${extension}`;

    const path = `images/products/${filename}`;

    const githubResponse = await fetch(
      `https://api.github.com/repos/mohammad1375h/alviko-store/contents/${path}`,
      {
        method: "PUT",
        headers: {
          "Authorization": `Bearer ${env.GITHUB_TOKEN}`,
          "Accept": "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "ALVIKO-Image-Uploader",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          message: `Add product image ${filename}`,
          content: toBase64(bytes),
          branch: "main"
        })
      }
    );

    if (!githubResponse.ok) {
      const details = await githubResponse.json().catch(() => ({}));

      return json({
        success: false,
        error: details.message ||
          `ذخیره تصویر در GitHub ناموفق بود (${githubResponse.status}).`
      }, 502);
    }

    const imageUrl =
      `https://raw.githubusercontent.com/mohammad1375h/alviko-store/main/${path}`;

    return json({
      success: true,
      image_url: imageUrl,
      filename
    });

  } catch (error) {
    return json({
      success: false,
      error: error.message ||
        "خطای غیرمنتظره در آپلود تصویر."
    }, 500);
  }
}
