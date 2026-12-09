const REVIEW_PAGE_SIZE_DEFAULT = 20;
const REVIEW_PAGE_SIZE_MAX = 50;
const REVIEW_PAGE_MAX = 10000;
const PUBLIC_COMMENTS_LIMIT = 5;
const OWNER_ONLY_READS = new Set(['orders', 'customers', 'reviews', 'discount-analytics', 'reports/sales', 'staff', 'finance']);

let reviewsSchemaInitialized = false;

export async function ensureCafeReviewsSchema(prisma) {
  // Schema changes are applied by Prisma migrations before application startup.
  void prisma;
  reviewsSchemaInitialized = true;
}

export function resetCafeReviewsSchemaCache() {
  reviewsSchemaInitialized = false;
}

export function requiresCafeOwnerAuthentication(subPath, method) {
  const isPublicReviewSubmission = subPath === 'reviews' && method === 'POST';
  const isPublicReviewRead = subPath === 'public-reviews' && method === 'GET';
  const isReviewReportSubmission = /^reviews\/[^/]+\/report$/.test(subPath) && method === 'POST';
  if (isPublicReviewSubmission || isPublicReviewRead || isReviewReportSubmission) return false;
  const isStaffSubRead = method === 'GET' && (subPath === 'staff' || subPath.startsWith('staff/') || subPath === 'finance' || subPath.startsWith('finance/'));
  return isStaffSubRead || (method === 'GET' && OWNER_ONLY_READS.has(subPath)) || method !== 'GET';
}

const REPORT_REASONS = new Set(['spam', 'offensive', 'inappropriate', 'fake', 'other']);
const COMPLETED_ORDER_STATUSES = ['done', 'completed', 'fulfilled', 'مكتمل', 'تم الاستلام'];
let reviewReportsSchemaReady = false;

function normalizePhoneTail(phone) {
  return String(phone || '').replace(/[^0-9]/g, '').slice(-9);
}

/**
 * Look up a completed customer order in PostgreSQL eligible for review submission.
 * Supports explicit orderId lookup or auto-picking the customer's latest unrated completed order.
 */
export async function findOrderForCustomerReview(prisma, cafeId, { orderId = '', customer = null } = {}) {
  const cleanOrderId = String(orderId || '').trim();
  const isAutoDirect = !cleanOrderId || cleanOrderId.startsWith('direct_');

  if (!isAutoDirect) {
    const bareId = cleanOrderId.replace(/^#/, '');
    const prefixedId = `#${bareId}`;
    const rows = await prisma.$queryRawUnsafe(
      `SELECT id, "cafeId", "customerPhone", status, "createdAt"
       FROM orders
       WHERE "cafeId" = $1 AND id IN ($2, $3)
       LIMIT 1`,
      cafeId,
      bareId,
      prefixedId,
    );
    const row = rows[0];
    if (!row) return null;
    return {
      ...row,
      state: row.status,
      phone: row.customerPhone || '',
    };
  }

  const tail = normalizePhoneTail(customer?.phoneNumber || '');
  if (!tail) return null;

  const candidates = await prisma.$queryRawUnsafe(
    `SELECT o.id, o."cafeId", o."customerPhone", o.status, o."createdAt"
     FROM orders o
     WHERE o."cafeId" = $1
       AND LOWER(COALESCE(o.status, '')) = ANY($2::text[])
       AND NOT EXISTS (
         SELECT 1 FROM cafe_customer_reviews r
         WHERE r.cafe_id = o."cafeId" AND r.order_id = o.id
       )
     ORDER BY o."createdAt" DESC, o.id DESC
     LIMIT 30`,
    cafeId,
    COMPLETED_ORDER_STATUSES.map((s) => s.toLowerCase()),
  );

  const matched = candidates.find((row) => normalizePhoneTail(row.customerPhone) === tail);
  if (!matched) return null;
  return {
    ...matched,
    state: matched.status,
    phone: matched.customerPhone || '',
  };
}

export async function reportCafeReview(prisma, cafeId, reviewId, { reporterKey = '', reason = 'inappropriate' } = {}) {
  const cleanReviewId = typeof reviewId === 'string' ? reviewId.trim() : '';
  if (!cleanReviewId) {
    throw Object.assign(new Error('معرّف التقييم غير صالح.'), { statusCode: 400 });
  }
  const cleanReporter = String(reporterKey || '').trim().slice(0, 120);
  if (!cleanReporter) {
    throw Object.assign(new Error('مطلوب تسجيل الدخول للإبلاغ عن التقييمات.'), { statusCode: 401 });
  }
  const cleanReason = REPORT_REASONS.has(String(reason || '').trim())
    ? String(reason).trim()
    : 'inappropriate';

  if (!reviewReportsSchemaReady) {
    await prisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS cafe_review_reports (
        id TEXT PRIMARY KEY,
        review_id VARCHAR(255) NOT NULL,
        cafe_id VARCHAR(80) NOT NULL,
        reporter_key VARCHAR(120) NOT NULL,
        reason VARCHAR(40) NOT NULL DEFAULT 'inappropriate',
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        UNIQUE (review_id, reporter_key)
      )
    `);
    reviewReportsSchemaReady = true;
  }

  const reviewRows = await prisma.$queryRawUnsafe(
    `SELECT id FROM cafe_customer_reviews WHERE cafe_id = $1 AND id = $2 AND COALESCE(is_hidden, FALSE) = FALSE LIMIT 1`,
    cafeId,
    cleanReviewId,
  );
  if (!reviewRows.length) {
    throw Object.assign(new Error('التقييم غير موجود.'), { statusCode: 404 });
  }

  const inserted = await prisma.$queryRawUnsafe(
    `INSERT INTO cafe_review_reports (id, review_id, cafe_id, reporter_key, reason)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (review_id, reporter_key) DO NOTHING
     RETURNING id`,
    `rep_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`,
    cleanReviewId,
    cafeId,
    cleanReporter,
    cleanReason,
  );

  return {
    reviewId: cleanReviewId,
    reported: true,
    alreadyReported: inserted.length === 0,
  };
}

export function parseReviewPagination(searchParams) {
  const requestedPage = Number(searchParams.get('page'));
  const requestedPageSize = Number(searchParams.get('pageSize'));
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0
    ? Math.min(requestedPage, REVIEW_PAGE_MAX)
    : 1;
  const pageSize = Number.isSafeInteger(requestedPageSize) && requestedPage > 0
    ? Math.min(requestedPageSize, REVIEW_PAGE_SIZE_MAX)
    : REVIEW_PAGE_SIZE_DEFAULT;

  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function parseReviewFilters(searchParams) {
  const rawRating = String(searchParams.get('rating') || 'all').trim();
  const rating = ['all', 'negative', '1', '2', '3', '4', '5'].includes(rawRating)
    ? rawRating
    : 'all';
  const withComment = searchParams.get('withComment') === '1' || searchParams.get('withComment') === 'true';
  const unreplied = searchParams.get('unreplied') === '1' || searchParams.get('unreplied') === 'true';
  const rawVis = String(searchParams.get('visibility') || 'all').trim();
  const visibility = ['all', 'hidden', 'visible'].includes(rawVis) ? rawVis : 'all';
  const search = String(searchParams.get('search') || '').trim().slice(0, 80);
  return { rating, withComment, unreplied, visibility, search };
}

function escapeLikePattern(value) {
  return String(value).replace(/[\\%_]/g, '\\$&');
}

export async function getCafeReviewPage(queryRaw, cafeId, page, pageSize, filters = {}) {
  const ratingFilter = filters?.rating || 'all';
  const withComment = Boolean(filters?.withComment);
  const unreplied = Boolean(filters?.unreplied);
  const includeHidden = Boolean(filters?.includeHidden);
  const visibility = includeHidden ? (filters?.visibility || 'all') : 'visible';
  const search = String(filters?.search || '').trim().slice(0, 80);

  const filterClauses = ['cafe_id = $1'];
  if (visibility === 'visible') {
    filterClauses.push('COALESCE(is_hidden, FALSE) = FALSE');
  } else if (visibility === 'hidden') {
    filterClauses.push('COALESCE(is_hidden, FALSE) = TRUE');
  }
  const params = [cafeId];

  if (ratingFilter === 'negative') {
    filterClauses.push('rating IN (1, 2)');
  } else if (['1', '2', '3', '4', '5'].includes(ratingFilter)) {
    params.push(Number(ratingFilter));
    filterClauses.push(`rating = $${params.length}`);
  }

  if (withComment) {
    filterClauses.push(`NULLIF(BTRIM(comment), '') IS NOT NULL`);
  }

  if (unreplied) {
    filterClauses.push(`NULLIF(BTRIM(COALESCE(owner_reply, '')), '') IS NULL`);
  }

  if (search.length > 0) {
    params.push(`%${escapeLikePattern(search)}%`);
    const idx = params.length;
    filterClauses.push(`(
      customer_name ILIKE $${idx} ESCAPE '\\'
      OR comment ILIKE $${idx} ESCAPE '\\'
      OR order_id ILIKE $${idx} ESCAPE '\\'
    )`);
  }

  const whereFiltered = filterClauses.join(' AND ');
  const limitIdx = params.length + 1;
  const offsetIdx = params.length + 2;
  params.push(pageSize, (page - 1) * pageSize);

  const rows = await queryRaw(`
    WITH summary AS (
      SELECT
        COUNT(*)::int AS "reviewCount",
        COALESCE(ROUND(AVG(rating)::numeric, 2), 0) AS "averageRating",
        COUNT(*) FILTER (WHERE NULLIF(BTRIM(comment), '') IS NOT NULL)::int AS "commentCount",
        COUNT(*) FILTER (WHERE rating = 1)::int AS "oneStarCount",
        COUNT(*) FILTER (WHERE rating = 2)::int AS "twoStarCount",
        COUNT(*) FILTER (WHERE rating = 3)::int AS "threeStarCount",
        COUNT(*) FILTER (WHERE rating = 4)::int AS "fourStarCount",
        COUNT(*) FILTER (WHERE rating = 5)::int AS "fiveStarCount",
        COALESCE((
          SELECT jsonb_agg(jsonb_build_object('tag', t.tag, 'count', t.cnt) ORDER BY t.cnt DESC)
          FROM (
            SELECT tag, COUNT(*)::int AS cnt
            FROM cafe_customer_reviews r2,
                 LATERAL jsonb_array_elements_text(COALESCE(r2.tags, '[]'::jsonb)) AS tag
            WHERE r2.cafe_id = $1 AND COALESCE(r2.is_hidden, FALSE) = FALSE
            GROUP BY tag
            ORDER BY cnt DESC
            LIMIT 6
          ) t
        ), '[]'::jsonb) AS "topTags"
      FROM cafe_customer_reviews
      WHERE cafe_id = $1 AND COALESCE(is_hidden, FALSE) = FALSE
    ),
    filtered_count AS (
      SELECT COUNT(*)::int AS "filteredCount"
      FROM cafe_customer_reviews
      WHERE ${whereFiltered}
    ),
    review_page AS (
      SELECT
        id,
        order_id AS "orderId",
        customer_name AS "customerName",
        rating,
        comment,
        tags,
        COALESCE(owner_reply, '') AS "ownerReply",
        owner_reply_at AS "ownerReplyAt",
        COALESCE(is_hidden, FALSE) AS "isHidden",
        created_at AS "createdAt"
      FROM cafe_customer_reviews
      WHERE ${whereFiltered}
      ORDER BY created_at DESC, id DESC
      LIMIT $${limitIdx} OFFSET $${offsetIdx}
    )
    SELECT
      summary.*,
      filtered_count."filteredCount",
      review_page.id,
      review_page."orderId",
      review_page."customerName",
      review_page.rating,
      review_page.comment,
      review_page.tags,
      review_page."ownerReply",
      review_page."ownerReplyAt",
      review_page."isHidden",
      review_page."createdAt"
    FROM summary, filtered_count
    LEFT JOIN review_page ON TRUE
    ORDER BY review_page."createdAt" DESC NULLS LAST, review_page.id DESC
  `, ...params);

  const aggregate = rows[0] || {};
  const reviewCount = Number(aggregate.reviewCount || 0);
  const filteredCount = aggregate.filteredCount !== undefined
    ? Number(aggregate.filteredCount || 0)
    : reviewCount;
  const summary = {
    reviewCount,
    averageRating: Number(aggregate.averageRating || 0),
    commentCount: Number(aggregate.commentCount || 0),
    distribution: {
      1: Number(aggregate.oneStarCount || 0),
      2: Number(aggregate.twoStarCount || 0),
      3: Number(aggregate.threeStarCount || 0),
      4: Number(aggregate.fourStarCount || 0),
      5: Number(aggregate.fiveStarCount || 0),
    },
  };
  const topTags = Array.isArray(aggregate.topTags) ? aggregate.topTags : [];
  const reviews = rows.filter((row) => row.id !== null && row.id !== undefined).map((row) => ({
    id: row.id,
    orderId: row.orderId,
    customerName: row.customerName,
    rating: Number(row.rating),
    comment: row.comment || '',
    tags: Array.isArray(row.tags) ? row.tags : [],
    ownerReply: row.ownerReply || '',
    ownerReplyAt: row.ownerReplyAt || null,
    ...(includeHidden ? { isHidden: Boolean(row.isHidden) } : {}),
    createdAt: row.createdAt,
  }));

  return {
    summary,
    filteredCount,
    topTags,
    reviews,
    page,
    pageSize,
    totalPages: Math.ceil(filteredCount / pageSize),
  };
}

export async function replyToCafeReview(prisma, cafeId, reviewId, replyText) {
  await ensureCafeReviewsSchema(prisma);
  if (typeof reviewId !== 'string' || !reviewId.trim()) {
    throw Object.assign(new Error('معرّف التقييم غير صالح.'), { statusCode: 400 });
  }
  const cleanReply = typeof replyText === 'string' ? replyText.trim() : '';
  if (!cleanReply || cleanReply.length > 500) {
    throw Object.assign(new Error('نص الرد يجب أن يكون بين 1 و 500 حرف.'), { statusCode: 400 });
  }
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE cafe_customer_reviews
     SET owner_reply = $3,
         owner_reply_at = NOW()
     WHERE cafe_id = $1 AND id = $2
     RETURNING id, order_id AS "orderId", customer_name AS "customerName", rating, comment, tags,
               owner_reply AS "ownerReply", owner_reply_at AS "ownerReplyAt", created_at AS "createdAt"`,
    cafeId,
    reviewId.trim(),
    cleanReply,
  );
  if (!rows.length) {
    throw Object.assign(new Error('التقييم غير موجود لهذا الكافيه.'), { statusCode: 404 });
  }
  return rows[0];
}

export async function getPublicCafeLatestComments(prisma, cafeId, limit = PUBLIC_COMMENTS_LIMIT) {
  await ensureCafeReviewsSchema(prisma);
  const safeLimit = Math.max(1, Math.min(PUBLIC_COMMENTS_LIMIT, parseInt(limit, 10) || PUBLIC_COMMENTS_LIMIT));
  const rows = await prisma.$queryRawUnsafe(`
    WITH agg AS (
      SELECT
        COUNT(*)::int AS "reviewCount",
        COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS "averageRating"
      FROM cafe_customer_reviews
      WHERE cafe_id = $1 AND COALESCE(is_hidden, FALSE) = FALSE
    ),
    latest_comments AS (
      SELECT
        id,
        customer_name AS "customerName",
        rating,
        comment,
        tags,
        COALESCE(owner_reply, '') AS "ownerReply",
        owner_reply_at AS "ownerReplyAt",
        COALESCE(is_hidden, FALSE) AS "isHidden",
        created_at AS "createdAt"
      FROM cafe_customer_reviews
      WHERE cafe_id = $1
        AND COALESCE(is_hidden, FALSE) = FALSE
        AND NULLIF(BTRIM(comment), '') IS NOT NULL
      ORDER BY created_at DESC, id DESC
      LIMIT $2
    )
    SELECT
      agg."reviewCount",
      agg."averageRating",
      latest_comments.id,
      latest_comments."customerName",
      latest_comments.rating,
      latest_comments.comment,
      latest_comments.tags,
      latest_comments."ownerReply",
      latest_comments."ownerReplyAt",
      latest_comments."createdAt"
    FROM agg
    LEFT JOIN latest_comments ON TRUE
    ORDER BY latest_comments."createdAt" DESC NULLS LAST, latest_comments.id DESC
  `, cafeId, safeLimit);

  const head = rows[0] || {};
  return {
    reviewCount: Number(head.reviewCount || 0),
    averageRating: Number(head.averageRating || 0),
    comments: rows
      .filter((r) => r.id !== null && r.id !== undefined)
      .map((r) => ({
        id: r.id,
        customerName: r.customerName || 'عميل CupBack',
        rating: Number(r.rating),
        comment: r.comment || '',
        tags: Array.isArray(r.tags) ? r.tags : [],
        ownerReply: r.ownerReply || '',
        ownerReplyAt: r.ownerReplyAt || null,
        createdAt: r.createdAt,
      })),
  };
}

export async function setCafeReviewVisibility(prisma, cafeId, reviewId, { isHidden, adminId = '' }) {
  await ensureCafeReviewsSchema(prisma);
  if (typeof reviewId !== 'string' || !reviewId.trim()) {
    throw Object.assign(new Error('معرّف التقييم غير صالح.'), { statusCode: 400 });
  }
  const hiddenFlag = Boolean(isHidden);
  const rows = await prisma.$queryRawUnsafe(
    `UPDATE cafe_customer_reviews
     SET is_hidden = $3,
         hidden_by_admin_id = CASE WHEN $3 THEN $4 ELSE '' END,
         hidden_at = CASE WHEN $3 THEN NOW() ELSE NULL END
     WHERE cafe_id = $1 AND id = $2
     RETURNING id, cafe_id AS "cafeId", is_hidden AS "isHidden"`,
    cafeId,
    reviewId.trim(),
    hiddenFlag,
    String(adminId || '').slice(0, 120),
  );
  if (!rows.length) {
    throw Object.assign(new Error('التقييم غير موجود لهذا الكافيه.'), { statusCode: 404 });
  }
  const agg = await prisma.$queryRawUnsafe(
    `SELECT COALESCE(ROUND(AVG(rating)::numeric, 1), 0) AS avg_rating
     FROM cafe_customer_reviews
     WHERE cafe_id = $1 AND COALESCE(is_hidden, FALSE) = FALSE`,
    cafeId,
  );
  if (agg[0]) {
    await prisma.$executeRawUnsafe(
      `UPDATE cafes SET rating = $1, "updatedAt" = NOW() WHERE id = $2`,
      Number(agg[0].avg_rating || 0),
      cafeId,
    );
  }
  return rows[0];
}
