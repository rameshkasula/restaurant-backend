/* eslint-disable prettier/prettier */
import * as mongoose from 'mongoose';
import { OrganizationSchema } from '../organization/schemas/organization.schema';
import { OutletSchema } from '../outlet/schemas/outlet.schema';
import { UserSchema } from '../user/schemas/user.schema';
import { MenuItemSchema } from '../menu-item/schemas/menu-item.schema';
import { OrderSchema } from '../order/schemas/order.schema';
import { UserRole } from '../user/enums/user-role.enum';
import * as fs from 'fs';
import * as path from 'path';
import { hashPassword } from '../utils/hash.util';
import { RestaurantRequestSchema } from '../restaurant-request/schemas/restaurant-request.schema';
import * as dotenv from 'dotenv';

dotenv.config();

async function runSeed() {
  // ── 1. Connect ──────────────────────────────────────────────────────────────
  const envPath = path.resolve(process.cwd(), '.env');
  let mongoUrl = process.env.MONGO_URL as string;

  if (fs.existsSync(envPath)) {
    const envConfig = fs.readFileSync(envPath, 'utf-8');
    const match = envConfig.match(/MONGO_URL=['"]?([^'"]+)['"]?/);
    if (match && match[1]) mongoUrl = match[1];
  }

  console.log('Connecting to MongoDB at:', mongoUrl);
  await mongoose.connect(mongoUrl);
  console.log('Connected to MongoDB');

  const superAdminEmail = process.env.SUPER_ADMIN_EMAIL;
  const superAdminPassword = process.env.SUPER_ADMIN_PASSWORD;

  // ── 2. Register Models ──────────────────────────────────────────────────────
  const OrganizationModel = mongoose.model('Organization', OrganizationSchema);
  const OutletModel = mongoose.model('Outlet', OutletSchema);
  const UserModel = mongoose.model('User', UserSchema);
  const MenuItemModel = mongoose.model('MenuItem', MenuItemSchema);
  const OrderModel = mongoose.model('Order', OrderSchema);
  const RequestModel = mongoose.model('Request', RestaurantRequestSchema);

  // ── 3. Clear existing data ──────────────────────────────────────────────────
  console.log('Clearing existing data...');
  await OrganizationModel.deleteMany({});
  await OutletModel.deleteMany({});
  await UserModel.deleteMany({});
  await MenuItemModel.deleteMany({});
  await OrderModel.deleteMany({});
  await RequestModel.deleteMany({});
  console.log('All collections cleared.');

  // ── 4. Seed Super Admin User ────────────────────────────────────────────────
  console.log('Seeding Super Admin user...');
  const superAdmin = await UserModel.create({
    role: UserRole.SUPER_ADMIN,
    email: superAdminEmail,
    passwordHash: hashPassword(superAdminPassword as string),
    isDeleted: false,
    isVerified: true,
  });

  console.log('\n========================================');
  console.log('OK Seed completed successfully!');
  console.log('========================================');
  console.log('Super Admin User created:');
  console.log(`  Email:    ${superAdmin.email}`);
  console.log(`  Password: SuperAdmin@9500`);
  console.log('========================================');

  await mongoose.disconnect();
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
