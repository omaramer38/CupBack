import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getCafeReviewPage,
  parseReviewPagination,
  requiresCafeOwnerAuthentication,
} from '../services/cafe-reviews.service.js';

test('only review submissions are public; owner review reads remain private', () => {
  assert.equal(requiresCafeOwnerAuthentication('reviews', 'POST'), false);
  assert.equal(requiresCafeOwnerAuthentication('reviews', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('orders', 'GET'), true);
  assert.equal(requiresCafeOwnerAuthentication('status', 'PUT'), true);
});

test('review pagination defaults safely and caps page size', () => {
  assert.deepEqual(parseReviewPagination(new URLSearchParams()), {
    page: 1,
    pageSize: 20,
    offset: 0,
  });
  assert.deepEqual(
    parseReviewPagination(new URLSearchParams('page=3&pageSize=500')),
    { page: 3, pageSize: 50, offset: 100 },
  );
  assert.deepEqual(
    parseReviewPagination(new URLSearchParams('page=-5&pageSize=0')),
    { page: 1, pageSize: 20, offset: 0 },
  );
});

test('review page includes real aggregates and excludes customer phone numbers', async () => {
  let queryArgs;
  const rows = [{
    reviewCount: 2,
    averageRating: '4.5',
    commentCount: 1,
    oneStarCount: 0,
    twoStarCount: 0,
    threeStarCount: 0,
    fourStarCount: 1,
    fiveStarCount: 1,
    id: 'review-2',
    orderId: 'order-2',
    customerName: 'Customer',
    customerPhone: '01000000000',
    rating: 5,
    comment: '',
    tags: ['fast'],
    createdAt: new Date('2026-11-20T12:00:00Z'),
  }];
  const result = await getCafeReviewPage(async (...args) => {
    queryArgs = args;
    return rows;
  }, 'cafe_1', 2, 10);

  assert.deepEqual(queryArgs.slice(1), ['cafe_1', 10, 10]);
  assert.deepEqual(result.summary, {
    reviewCount: 2,
    averageRating: 4.5,
    commentCount: 1,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 1, 5: 1 },
  });
  assert.equal(result.reviews[0].orderId, 'order-2');
  assert.equal('customerPhone' in result.reviews[0], false);
  assert.equal(result.page, 2);
  assert.equal(result.pageSize, 10);
  assert.equal(result.totalPages, 1);
});

test('review page returns empty reviews with zero-valued summary', async () => {
  const result = await getCafeReviewPage(async () => [{
    reviewCount: 0,
    averageRating: null,
    commentCount: 0,
    oneStarCount: 0,
    twoStarCount: 0,
    threeStarCount: 0,
    fourStarCount: 0,
    fiveStarCount: 0,
    id: null,
  }], 'cafe_1', 1, 20);

  assert.deepEqual(result.summary, {
    reviewCount: 0,
    averageRating: 0,
    commentCount: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  });
  assert.deepEqual(result.reviews, []);
});

import {
  getPublicCafeLatestComments,
  parseReviewFilters,
  replyToCafeReview,
  resetCafeReviewsSchemaCache,
} from '../services/cafe-reviews.service.js';

test('public-reviews GET is public while owner reply POST requires owner auth', () => {
  assert.equal(requiresCafeOwnerAuthentication('public-reviews', 'GET'), false);
  assert.equal(requiresCafeOwnerAuthentication('reviews/rev_1/reply', 'POST'), true);
});

test('parseReviewFilters enforces rating allowlist and trims search', () => {
  const filters = parseReviewFilters(new URLSearchParams('rating=INVALID&withComment=1&search=  latte  '));
  assert.deepEqual(filters, { rating: 'all', withComment: true, unreplied: false, visibility: 'all', search: 'latte' });
  const neg = parseReviewFilters(new URLSearchParams('rating=negative&unreplied=1&visibility=hidden'));
  assert.equal(neg.rating, 'negative');
  assert.equal(neg.unreplied, true);
  assert.equal(neg.visibility, 'hidden');
});

test('getPublicCafeLatestComments caps limit to 5 and includes ownerReply without phone', async () => {
  resetCafeReviewsSchemaCache();
  let capturedLimit = null;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql, cafeId, limit) {
      capturedLimit = limit;
      return [{
        reviewCount: 12,
        averageRating: '4.7',
        id: 'r1',
        customerName: 'أحمد',
        rating: 5,
        comment: 'ممتاز',
        tags: ['قهوة مظبوطة'],
        ownerReply: 'نورتنا يا فندم',
        ownerReplyAt: '2026-11-29',
        createdAt: '2026-11-29',
      }];
    },
  };

  const res = await getPublicCafeLatestComments(mockPrisma, 'cafe_1', 50);
  assert.equal(capturedLimit, 5);
  assert.equal(res.reviewCount, 12);
  assert.equal(res.averageRating, 4.7);
  assert.equal(res.comments[0].ownerReply, 'نورتنا يا فندم');
  assert.equal('customerPhone' in res.comments[0], false);
});

test('replyToCafeReview rejects empty or overly long replies', async () => {
  resetCafeReviewsSchemaCache();
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe() { return []; },
  };
  await assert.rejects(() => replyToCafeReview(mockPrisma, 'cafe_1', 'r1', '   '), (e) => e.statusCode === 400);
  await assert.rejects(() => replyToCafeReview(mockPrisma, 'cafe_1', 'r1', 'a'.repeat(501)), (e) => e.statusCode === 400);
});

import {
  findOrderForCustomerReview,
  reportCafeReview,
  setCafeReviewVisibility,
} from '../services/cafe-reviews.service.js';

test('setCafeReviewVisibility updates is_hidden and recalculates cafe rating', async () => {
  resetCafeReviewsSchemaCache();
  let updatedRating = null;
  const mockPrisma = {
    async $executeRawUnsafe(sql, ...args) {
      if (sql.includes('UPDATE cafes SET rating')) {
        updatedRating = args[0];
      }
      return 1;
    },
    async $queryRawUnsafe(sql) {
      if (sql.includes('UPDATE cafe_customer_reviews')) {
        return [{ id: 'r1', cafeId: 'cafe_1', isHidden: true }];
      }
      return [{ avg_rating: '4.8' }];
    },
  };

  const res = await setCafeReviewVisibility(mockPrisma, 'cafe_1', 'r1', { isHidden: true, adminId: 'admin_1' });
  assert.equal(res.isHidden, true);
  assert.equal(updatedRating, 4.8);
});

test('review reporting is customer-accessible and deduplicates repeat reports', async () => {
  assert.equal(requiresCafeOwnerAuthentication('reviews/rev_1/report', 'POST'), false);
  let insertCount = 0;
  const mockPrisma = {
    async $executeRawUnsafe() { return 0; },
    async $queryRawUnsafe(sql) {
      if (sql.includes('FROM cafe_customer_reviews')) {
        return [{ id: 'rev_1' }];
      }
      insertCount++;
      return insertCount === 1 ? [{ id: 'rep_1' }] : [];
    },
  };
  const first = await reportCafeReview(mockPrisma, 'cafe_1', 'rev_1', { reporterKey: 'cust_1', reason: 'spam' });
  const second = await reportCafeReview(mockPrisma, 'cafe_1', 'rev_1', { reporterKey: 'cust_1', reason: 'spam' });
  assert.equal(first.reported, true);
  assert.equal(first.alreadyReported, false);
  assert.equal(second.alreadyReported, true);
});

test('findOrderForCustomerReview resolves latest unrated completed order for auto/direct reviews', async () => {
  const mockPrisma = {
    async $queryRawUnsafe() {
      return [
        { id: 'ord_other', cafeId: 'cafe_1', customerPhone: '01099999999', status: 'done' },
        { id: 'ord_mine', cafeId: 'cafe_1', customerPhone: '+201012345678', status: 'done' },
      ];
    },
  };
  const order = await findOrderForCustomerReview(mockPrisma, 'cafe_1', {
    orderId: 'direct_123',
    customer: { phoneNumber: '01012345678' },
  });
  assert.equal(order?.id, 'ord_mine');
  assert.equal(order?.state, 'done');
});
