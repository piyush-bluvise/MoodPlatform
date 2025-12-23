import { db } from "./db";
import {
  users, refreshTokens, moods, groups, groupMembers,
  type User, type InsertUser, type InsertMood, type Mood, type Group, type InsertGroup, type RefreshToken
} from "@shared/schema";
import { eq } from "drizzle-orm";

export interface IStorage {
  // Users
  getUser(id: number): Promise<User | undefined>;
  getUserByEmail(email: string): Promise<User | undefined>;
  getUserByGoogleId(googleId: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUserLogin(id: number): Promise<void>;

  // Tokens
  saveRefreshToken(userId: number, token: string, expiresAt: Date): Promise<void>;
  findRefreshToken(token: string): Promise<RefreshToken | undefined>;
  deleteRefreshToken(token: string): Promise<void>;
  deleteRefreshTokensForUser(userId: number): Promise<void>;

  // Moods
  createMood(userId: number, mood: InsertMood): Promise<Mood>;
  getMoodsByUser(userId: number): Promise<Mood[]>;

  // Groups
  createGroup(group: InsertGroup): Promise<Group>;
  getGroupsByManager(managerId: number): Promise<Group[]>;
}

export class DatabaseStorage implements IStorage {
  async getUser(id: number): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.id, id));
    return user;
  }

  async getUserByEmail(email: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.email, email));
    return user;
  }

  async getUserByGoogleId(googleId: string): Promise<User | undefined> {
    const [user] = await db.select().from(users).where(eq(users.googleId, googleId));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [newUser] = await db.insert(users).values(user).returning();
    return newUser;
  }

  async updateUserLogin(id: number): Promise<void> {
    await db.update(users).set({ lastLoginAt: new Date() }).where(eq(users.id, id));
  }

  async saveRefreshToken(userId: number, token: string, expiresAt: Date): Promise<void> {
    await db.insert(refreshTokens).values({ userId, token, expiresAt });
  }

  async findRefreshToken(token: string): Promise<RefreshToken | undefined> {
    const [rt] = await db.select().from(refreshTokens).where(eq(refreshTokens.token, token));
    return rt;
  }

  async deleteRefreshToken(token: string): Promise<void> {
    await db.delete(refreshTokens).where(eq(refreshTokens.token, token));
  }

  async deleteRefreshTokensForUser(userId: number): Promise<void> {
    await db.delete(refreshTokens).where(eq(refreshTokens.userId, userId));
  }

  async createMood(userId: number, mood: InsertMood): Promise<Mood> {
    const [newMood] = await db.insert(moods).values({ ...mood, userId }).returning();
    return newMood;
  }

  async getMoodsByUser(userId: number): Promise<Mood[]> {
    return await db.select().from(moods).where(eq(moods.userId, userId));
  }

  async createGroup(group: InsertGroup): Promise<Group> {
    const [newGroup] = await db.insert(groups).values(group).returning();
    return newGroup;
  }

  async getGroupsByManager(managerId: number): Promise<Group[]> {
    return await db.select().from(groups).where(eq(groups.managerId, managerId));
  }
}

export const storage = new DatabaseStorage();
