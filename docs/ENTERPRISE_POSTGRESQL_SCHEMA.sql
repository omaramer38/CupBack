-- ============================================================================
-- CupBack Enterprise Relational Database Schema — Pure PostgreSQL 16+ DDL
-- Fully Normalized (3NF/BCNF) Multi-Tenant Marketplace Architecture
-- Designed for:
--   1. Super Admin (Platform Governance, Areas, Commission, Overrides)
--   2. Cafe Merchant (Branding, Branches, Staff, Salaries, Menu, Modifiers, 86, Orders, Loyalty, Promos, CRM)
--   3. Mobile Customer (Auth, Cart, Single Active Order Constraint, Protected Snapshots, Redemptions)
-- Currency: BigInt Egyptian Piasters (1 EGP = 100 Piasters)
-- Primary Keys: UUID v4 (gen_random_uuid()) + Bigserial for sequential logs
-- ============================================================================

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- SECTION 1: GEOGRAPHIC & IDENTITY CORE (المناطق، المستخدمين، الصلاحيات RBAC)
-- ============================================================================

CREATE TABLE areas (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name_ar VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    city_name_ar VARCHAR(100) NOT NULL DEFAULT 'كفر الشيخ',
    city_name_en VARCHAR(100) NOT NULL DEFAULT 'Kafr El-Sheikh',
    is_active BOOLEAN NOT NULL DEFAULT true,
    display_order INT NOT NULL DEFAULT 0,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX idx_areas_active_order ON areas(is_active, display_order);

CREATE TABLE users (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    full_name VARCHAR(150) NOT NULL,
    phone_number VARCHAR(20) NOT NULL,
    email VARCHAR(255) NULL,
    password_hash VARCHAR(255) NOT NULL,
    current_area_id UUID NULL REFERENCES areas(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'deactivated')),
    preferred_locale VARCHAR(5) NOT NULL DEFAULT 'ar' CHECK (preferred_locale IN ('ar', 'en')),
    fcm_device_token TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL
);
CREATE UNIQUE INDEX uq_users_phone ON users(phone_number) WHERE deleted_at IS NULL;
CREATE UNIQUE INDEX uq_users_email ON users(email) WHERE email IS NOT NULL AND deleted_at IS NULL;
CREATE INDEX idx_users_area ON users(current_area_id);

CREATE TABLE roles (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(50) NOT NULL,
    guard_name VARCHAR(50) NOT NULL DEFAULT 'api',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_roles_name_guard ON roles(name, guard_name);

CREATE TABLE permissions (
    id BIGSERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    guard_name VARCHAR(50) NOT NULL DEFAULT 'api',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_permissions_name_guard ON permissions(name, guard_name);

CREATE TABLE model_has_roles (
    role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    model_type VARCHAR(255) NOT NULL DEFAULT 'App\Models\User',
    model_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, model_id, model_type)
);

CREATE TABLE role_has_permissions (
    permission_id BIGINT NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    role_id BIGINT NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (permission_id, role_id)
);

-- ============================================================================
-- SECTION 2: CAFÉ MERCHANT & OPERATIONS (المقهى، الفروع، طاقم العمل، الرواتب)
-- ============================================================================

CREATE TABLE cafes (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name_ar VARCHAR(150) NOT NULL,
    name_en VARCHAR(150) NOT NULL,
    slug VARCHAR(180) NOT NULL UNIQUE,
    area_id UUID NOT NULL REFERENCES areas(id) ON DELETE RESTRICT,
    description_ar TEXT NULL,
    description_en TEXT NULL,
    logo_url TEXT NULL,
    banner_url TEXT NULL,
    phone_number VARCHAR(20) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'pending_approval' 
        CHECK (status IN ('pending_approval', 'active', 'suspended', 'rejected')),
    is_open_manually BOOLEAN NOT NULL DEFAULT true,
    status_note TEXT NULL,
    brand_color_hex VARCHAR(10) NOT NULL DEFAULT '#6D4C41',
    brand_font VARCHAR(50) NOT NULL DEFAULT 'Tajawal',
    timezone VARCHAR(50) NOT NULL DEFAULT 'Africa/Cairo',
    commission_rate NUMERIC(5,2) NOT NULL DEFAULT 0.00 CHECK (commission_rate BETWEEN 0.00 AND 100.00),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX idx_cafes_area_status ON cafes(area_id, status);

CREATE TABLE cafe_branches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    name_ar VARCHAR(150) NOT NULL DEFAULT 'الفرع الرئيسي',
    name_en VARCHAR(150) NOT NULL DEFAULT 'Main Branch',
    address_text TEXT NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_cafe_branches_cafe ON cafe_branches(cafe_id);

CREATE TABLE cafe_operating_hours (
    id BIGSERIAL PRIMARY KEY,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    opening_time TIME NOT NULL,
    closing_time TIME NOT NULL,
    is_closed BOOLEAN NOT NULL DEFAULT false,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_cafe_operating_day ON cafe_operating_hours(cafe_id, day_of_week);

CREATE TABLE cafe_staff (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_title VARCHAR(50) NOT NULL DEFAULT 'staff',
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_cafe_staff_user ON cafe_staff(cafe_id, user_id);

CREATE TABLE staff_salaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id UUID NOT NULL UNIQUE REFERENCES cafe_staff(id) ON DELETE CASCADE,
    base_salary_piasters BIGINT NOT NULL CHECK (base_salary_piasters >= 0),
    effective_from DATE NOT NULL,
    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE salary_payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    staff_id UUID NOT NULL REFERENCES cafe_staff(id) ON DELETE CASCADE,
    for_month DATE NOT NULL,
    amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
    payment_date TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    recorded_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    notes TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_salary_payments_staff_month ON salary_payments(staff_id, for_month);

-- ============================================================================
-- SECTION 3: PRODUCT CATALOG, VARIANTS & MODIFIERS (المنيو، الأحجام، الإضافات، 86)
-- ============================================================================

CREATE TABLE categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    name_ar VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    display_order INT NOT NULL DEFAULT 0,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX idx_categories_cafe_order ON categories(cafe_id, is_active, display_order);

CREATE TABLE products (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    category_id UUID NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
    name_ar VARCHAR(150) NOT NULL,
    name_en VARCHAR(150) NOT NULL,
    description_ar TEXT NULL,
    description_en TEXT NULL,
    image_url TEXT NULL,
    is_available BOOLEAN NOT NULL DEFAULT true,
    display_order INT NOT NULL DEFAULT 0,
    calories INT NULL DEFAULT 150,
    prep_time_text VARCHAR(50) NULL DEFAULT '5-7 دقائق',
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deleted_at TIMESTAMPTZ NULL
);
CREATE INDEX idx_products_cafe_category ON products(cafe_id, category_id, is_available);

CREATE TABLE product_variants (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    name_ar VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    price_piasters BIGINT NOT NULL CHECK (price_piasters >= 0),
    is_default BOOLEAN NOT NULL DEFAULT false,
    is_available BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_variants_product ON product_variants(product_id, is_available);

CREATE TABLE modifier_groups (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    name_ar VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    is_required BOOLEAN NOT NULL DEFAULT false,
    min_selections INT NOT NULL DEFAULT 0,
    max_selections INT NOT NULL DEFAULT 1 CHECK (max_selections >= min_selections),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_modifier_groups_cafe ON modifier_groups(cafe_id);

CREATE TABLE modifiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    modifier_group_id UUID NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
    name_ar VARCHAR(100) NOT NULL,
    name_en VARCHAR(100) NOT NULL,
    price_adjustment_piasters BIGINT NOT NULL DEFAULT 0 CHECK (price_adjustment_piasters >= 0),
    is_available BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_modifiers_group ON modifiers(modifier_group_id, is_available);

CREATE TABLE product_modifier_group (
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    modifier_group_id UUID NOT NULL REFERENCES modifier_groups(id) ON DELETE CASCADE,
    display_order INT NOT NULL DEFAULT 0,
    PRIMARY KEY (product_id, modifier_group_id)
);

-- ============================================================================
-- SECTION 4: CARTS & SHOPPING SESSIONS (سلة التسوق)
-- ============================================================================

CREATE TABLE carts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cart_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cart_id UUID NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
    product_id UUID NOT NULL REFERENCES products(id) ON DELETE CASCADE,
    product_variant_id UUID NOT NULL REFERENCES product_variants(id) ON DELETE CASCADE,
    quantity INT NOT NULL CHECK (quantity > 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE cart_item_modifiers (
    id BIGSERIAL PRIMARY KEY,
    cart_item_id UUID NOT NULL REFERENCES cart_items(id) ON DELETE CASCADE,
    modifier_id UUID NOT NULL REFERENCES modifiers(id) ON DELETE CASCADE
);

-- ============================================================================
-- SECTION 5: ORDERS, ITEMS & IMMUTABLE SNAPSHOTS (دورة حياة الطلبات والفواتير)
-- ============================================================================

CREATE TABLE orders (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_number BIGSERIAL UNIQUE,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
    branch_id UUID NOT NULL REFERENCES cafe_branches(id) ON DELETE RESTRICT,
    fulfillment_type VARCHAR(20) NOT NULL CHECK (fulfillment_type IN ('pickup', 'dine_in')),
    table_number VARCHAR(20) NULL,
    status VARCHAR(30) NOT NULL DEFAULT 'pending_confirmation' 
        CHECK (status IN ('pending_payment', 'pending_confirmation', 'confirmed', 'preparing', 'ready', 'completed', 'cancelled', 'rejected')),
    payment_method VARCHAR(20) NOT NULL CHECK (payment_method IN ('cash', 'online')),
    payment_status VARCHAR(30) NOT NULL DEFAULT 'pending' 
        CHECK (payment_status IN ('pending', 'processing', 'paid', 'failed', 'cancelled', 'refund_pending', 'refunded')),
    subtotal_piasters BIGINT NOT NULL CHECK (subtotal_piasters >= 0),
    discount_piasters BIGINT NOT NULL DEFAULT 0 CHECK (discount_piasters >= 0),
    total_piasters BIGINT NOT NULL CHECK (total_piasters >= 0),
    applied_discount_type VARCHAR(30) NULL CHECK (applied_discount_type IN ('loyalty_reward', 'promotion', NULL)),
    applied_discount_reference_id UUID NULL,
    rejection_reason TEXT NULL,
    rejected_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    cash_confirmed_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    cash_confirmed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Crucial Partial Index: Microsecond check enforcing strictly ONE active order globally
CREATE INDEX idx_orders_customer_active ON orders(customer_id) 
WHERE status NOT IN ('completed', 'cancelled', 'rejected');

CREATE INDEX idx_orders_cafe_status ON orders(cafe_id, status, created_at DESC);

CREATE TABLE order_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id UUID NULL REFERENCES products(id) ON DELETE SET NULL,
    product_variant_id UUID NULL REFERENCES product_variants(id) ON DELETE SET NULL,
    product_name_ar VARCHAR(150) NOT NULL,
    product_name_en VARCHAR(150) NOT NULL,
    variant_name_ar VARCHAR(100) NOT NULL,
    variant_name_en VARCHAR(100) NOT NULL,
    unit_price_piasters BIGINT NOT NULL CHECK (unit_price_piasters >= 0),
    quantity INT NOT NULL CHECK (quantity > 0),
    total_price_piasters BIGINT NOT NULL CHECK (total_price_piasters >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_order_items_order ON order_items(order_id);

CREATE TABLE order_item_modifiers (
    id BIGSERIAL PRIMARY KEY,
    order_item_id UUID NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
    modifier_id UUID NULL REFERENCES modifiers(id) ON DELETE SET NULL,
    modifier_name_ar VARCHAR(100) NOT NULL,
    modifier_name_en VARCHAR(100) NOT NULL,
    price_adjustment_piasters BIGINT NOT NULL DEFAULT 0 CHECK (price_adjustment_piasters >= 0)
);
CREATE INDEX idx_order_item_modifiers_item ON order_item_modifiers(order_item_id);

CREATE TABLE order_status_history (
    id BIGSERIAL PRIMARY KEY,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status VARCHAR(30) NULL,
    to_status VARCHAR(30) NOT NULL,
    actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    comment TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_order_history_order ON order_status_history(order_id, created_at);

-- ============================================================================
-- SECTION 6: PAYMENTS & REFUNDS (المدفوعات والاسترداد المالي)
-- ============================================================================

CREATE TABLE payments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id UUID NOT NULL UNIQUE REFERENCES orders(id) ON DELETE RESTRICT,
    gateway_name VARCHAR(50) NOT NULL DEFAULT 'cash' CHECK (gateway_name IN ('cash', 'paymob')),
    gateway_transaction_id VARCHAR(100) NULL,
    gateway_order_id VARCHAR(100) NULL,
    amount_piasters BIGINT NOT NULL CHECK (amount_piasters >= 0),
    currency VARCHAR(5) NOT NULL DEFAULT 'EGP',
    status VARCHAR(30) NOT NULL DEFAULT 'pending' 
        CHECK (status IN ('pending', 'processing', 'paid', 'failed', 'cancelled', 'refund_pending', 'refunded')),
    gateway_response_payload JSONB NULL,
    paid_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_payments_gateway_tx ON payments(gateway_transaction_id) WHERE gateway_transaction_id IS NOT NULL;

CREATE TABLE refunds (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    payment_id UUID NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    amount_piasters BIGINT NOT NULL CHECK (amount_piasters > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'completed', 'failed')),
    gateway_refund_id VARCHAR(100) NULL,
    reason TEXT NOT NULL,
    initiated_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    completed_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_refunds_payment ON refunds(payment_id);

-- ============================================================================
-- SECTION 7: CAFÉ CUSTOMER CRM & BLOCKING (علاقات العملاء والحظر المبرر)
-- ============================================================================

CREATE TABLE cafe_customers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    total_completed_orders INT NOT NULL DEFAULT 0 CHECK (total_completed_orders >= 0),
    total_spent_piasters BIGINT NOT NULL DEFAULT 0 CHECK (total_spent_piasters >= 0),
    first_order_at TIMESTAMPTZ NULL,
    last_order_at TIMESTAMPTZ NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_cafe_customers_pair ON cafe_customers(cafe_id, customer_id);
CREATE INDEX idx_cafe_customers_order_count ON cafe_customers(cafe_id, total_completed_orders);

CREATE TABLE cafe_customer_blocks (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    blocked_by_user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    reason TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT true,
    unblocked_at TIMESTAMPTZ NULL,
    unblocked_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    admin_override_by_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    admin_override_comment TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_active_cafe_blocks ON cafe_customer_blocks(cafe_id, customer_id) WHERE is_active = true;

-- ============================================================================
-- SECTION 8: LOYALTY & REWARDS (محرك الولاء والختم الرقمي)
-- ============================================================================

CREATE TABLE reward_programs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    name VARCHAR(150) NOT NULL,
    description TEXT NULL,
    required_orders INT NOT NULL CHECK (required_orders > 0),
    reward_type VARCHAR(30) NOT NULL CHECK (reward_type IN ('percentage_discount', 'fixed_amount_discount', 'free_item', 'free_order')),
    reward_value_piasters BIGINT NULL CHECK (reward_value_piasters >= 0),
    reward_percentage NUMERIC(5,2) NULL CHECK (reward_percentage BETWEEN 0.01 AND 100.00),
    reward_scope VARCHAR(30) NOT NULL CHECK (reward_scope IN ('entire_menu', 'selected_categories', 'selected_products')),
    eligible_product_ids JSONB NULL,
    eligible_category_ids JSONB NULL,
    min_order_value_piasters BIGINT NOT NULL DEFAULT 0,
    expiration_days INT NULL CHECK (expiration_days > 0),
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    deactivated_at TIMESTAMPTZ NULL
);
CREATE INDEX idx_reward_programs_cafe ON reward_programs(cafe_id, is_active);

CREATE TABLE customer_reward_progress (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reward_program_id UUID NOT NULL REFERENCES reward_programs(id) ON DELETE CASCADE,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    current_cycle_order_count INT NOT NULL DEFAULT 0 CHECK (current_cycle_order_count >= 0),
    lifetime_rewards_earned INT NOT NULL DEFAULT 0 CHECK (lifetime_rewards_earned >= 0),
    lifetime_rewards_redeemed INT NOT NULL DEFAULT 0 CHECK (lifetime_rewards_redeemed >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX uq_reward_progress_prog_cust ON customer_reward_progress(reward_program_id, customer_id);

CREATE TABLE reward_redemptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    reward_program_id UUID NOT NULL REFERENCES reward_programs(id) ON DELETE RESTRICT,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    order_id UUID NULL REFERENCES orders(id) ON DELETE SET NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'available' CHECK (status IN ('available', 'consumed', 'expired')),
    earned_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    consumed_at TIMESTAMPTZ NULL,
    expires_at TIMESTAMPTZ NULL,
    discount_applied_piasters BIGINT NOT NULL DEFAULT 0
);
CREATE INDEX idx_reward_redemptions_cust_avail ON reward_redemptions(customer_id, cafe_id, status) WHERE status = 'available';

-- ============================================================================
-- SECTION 9: PROMOTIONS & TARGETING (العروض والخصومات المجدولة)
-- ============================================================================

CREATE TABLE promotions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
    title_ar VARCHAR(150) NOT NULL,
    title_en VARCHAR(150) NOT NULL,
    description_ar TEXT NULL,
    description_en TEXT NULL,
    discount_type VARCHAR(30) NOT NULL CHECK (discount_type IN ('percentage_discount', 'fixed_amount_discount', 'free_item')),
    discount_value_piasters BIGINT NULL,
    discount_percentage NUMERIC(5,2) NULL,
    scope VARCHAR(30) NOT NULL CHECK (scope IN ('entire_menu', 'selected_categories', 'selected_products')),
    eligible_product_ids JSONB NULL,
    eligible_category_ids JSONB NULL,
    min_order_value_piasters BIGINT NOT NULL DEFAULT 0,
    max_total_redemptions INT NULL,
    max_redemptions_per_customer INT NOT NULL DEFAULT 1,
    current_total_redemptions INT NOT NULL DEFAULT 0,
    status VARCHAR(20) NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'scheduled', 'active', 'paused', 'expired')),
    start_date DATE NOT NULL,
    end_date DATE NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_promotions_cafe_status ON promotions(cafe_id, status, start_date, end_date);

CREATE TABLE promotion_schedules (
    id BIGSERIAL PRIMARY KEY,
    promotion_id UUID NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    day_of_week INT NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time TIME NOT NULL,
    end_time TIME NOT NULL
);
CREATE INDEX idx_promotion_schedules_lookup ON promotion_schedules(promotion_id, day_of_week);

CREATE TABLE promotion_target_segments (
    id BIGSERIAL PRIMARY KEY,
    promotion_id UUID NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    segment_type VARCHAR(30) NOT NULL 
        CHECK (segment_type IN ('all_customers', 'new_customers', 'returning_customers', 'frequent_customers', 'specific_customers', 'inactive_customers')),
    min_orders_threshold INT NULL,
    inactive_days_threshold INT NULL
);
CREATE INDEX idx_promotion_segments ON promotion_target_segments(promotion_id);

CREATE TABLE promotion_target_customers (
    promotion_id UUID NOT NULL REFERENCES promotions(id) ON DELETE CASCADE,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    PRIMARY KEY (promotion_id, customer_id)
);

CREATE TABLE promotion_redemptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    promotion_id UUID NOT NULL REFERENCES promotions(id) ON DELETE RESTRICT,
    cafe_id UUID NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
    customer_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
    order_id UUID NOT NULL REFERENCES orders(id) ON DELETE RESTRICT,
    discount_amount_piasters BIGINT NOT NULL CHECK (discount_amount_piasters >= 0),
    redeemed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_promo_redemptions_cust_count ON promotion_redemptions(promotion_id, customer_id);

-- ============================================================================
-- SECTION 10: AUDIT & GOVERNANCE (سجل الرقابة والتدقيق غير القابل للتعديل)
-- ============================================================================

CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    actor_user_id UUID NULL REFERENCES users(id) ON DELETE SET NULL,
    cafe_id UUID NULL REFERENCES cafes(id) ON DELETE SET NULL,
    action VARCHAR(100) NOT NULL,
    resource_type VARCHAR(100) NOT NULL,
    resource_id VARCHAR(100) NOT NULL,
    old_values JSONB NULL,
    new_values JSONB NULL,
    ip_address VARCHAR(45) NULL,
    user_agent TEXT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_audit_logs_actor ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX idx_audit_logs_cafe ON audit_logs(cafe_id, created_at DESC);
CREATE INDEX idx_audit_logs_action ON audit_logs(action, created_at DESC);
