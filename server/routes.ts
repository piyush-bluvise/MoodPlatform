import type { Express, Request, Response, NextFunction } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { api, errorSchemas } from "@shared/routes";
import { z } from "zod";
import { OAuth2Client } from "google-auth-library";
import jwt from "jsonwebtoken";
import { UserRole } from "@shared/schema";

// Environment variables (should be set in Replit Secrets/Env)
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "mock-google-client-id";
const JWT_SECRET = process.env.JWT_SECRET || "dev-jwt-secret";
const REFRESH_SECRET = process.env.REFRESH_SECRET || "dev-refresh-secret";

// Google Client
const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

// Middleware to verify JWT
const authenticateToken = (req: Request, res: Response, next: NextFunction) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];

  if (!token) return res.status(401).json({ message: "No token provided" });

  jwt.verify(token, JWT_SECRET, (err: any, user: any) => {
    if (err) return res.status(403).json({ message: "Invalid or expired token" });
    (req as any).user = user;
    next();
  });
};

// Middleware for Role-Based Access Control
const authorizeRoles = (...allowedRoles: string[]) => {
  return (req: Request, res: Response, next: NextFunction) => {
    const user = (req as any).user;
    if (!user || !allowedRoles.includes(user.role)) {
      return res.status(403).json({ message: "Forbidden: Insufficient permissions" });
    }
    next();
  };
};

export async function registerRoutes(
  httpServer: Server,
  app: Express
): Promise<Server> {

  // === Auth Routes ===

  app.post(api.auth.google.path, async (req, res) => {
    try {
      const { idToken } = api.auth.google.input.parse(req.body);

      // Verify Google Token
      let payload;
      if (GOOGLE_CLIENT_ID === "mock-google-client-id") {
         // Dev/Test backdoor for when no real Google ID is set
         payload = {
            sub: "mock-google-id-" + Math.random(),
            email: "test@example.com",
            name: "Test User",
            picture: "https://via.placeholder.com/150"
         };
         console.log("Using Mock Google Payload:", payload);
      } else {
        const ticket = await googleClient.verifyIdToken({
          idToken,
          audience: GOOGLE_CLIENT_ID,
        });
        payload = ticket.getPayload();
      }

      if (!payload || !payload.email) {
        return res.status(400).json({ message: "Invalid Google Token" });
      }

      // Find or Create User
      let user = await storage.getUserByEmail(payload.email);
      if (!user) {
        user = await storage.createUser({
          email: payload.email,
          name: payload.name || "Unknown",
          googleId: payload.sub,
          profileImage: payload.picture,
          role: UserRole.EMPLOYEE, // Default role
          status: "ACTIVE",
        });
      } else {
        await storage.updateUserLogin(user.id);
      }

      // Issue Tokens
      const accessToken = jwt.sign(
        { sub: user.id, email: user.email, role: user.role },
        JWT_SECRET,
        { expiresIn: '15m' }
      );

      const refreshToken = jwt.sign(
        { sub: user.id },
        REFRESH_SECRET,
        { expiresIn: '7d' }
      );

      // Save Refresh Token
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + 7);
      await storage.saveRefreshToken(user.id, refreshToken, expiresAt);

      res.json({
        accessToken,
        refreshToken,
        user
      });

    } catch (err) {
      console.error("Auth Error:", err);
      res.status(400).json({ message: "Authentication failed" });
    }
  });

  app.post(api.auth.refresh.path, async (req, res) => {
    try {
      const { refreshToken } = api.auth.refresh.input.parse(req.body);
      
      // Verify in DB
      const storedToken = await storage.findRefreshToken(refreshToken);
      if (!storedToken) return res.status(401).json({ message: "Invalid refresh token" });
      
      if (new Date() > storedToken.expiresAt) {
        await storage.deleteRefreshToken(refreshToken);
        return res.status(401).json({ message: "Refresh token expired" });
      }

      // Verify Signature
      jwt.verify(refreshToken, REFRESH_SECRET, async (err: any, decoded: any) => {
        if (err) return res.status(403).json({ message: "Invalid token signature" });

        const user = await storage.getUser(decoded.sub);
        if (!user) return res.status(401).json({ message: "User not found" });

        // Issue new Access Token
        const accessToken = jwt.sign(
          { sub: user.id, email: user.email, role: user.role },
          JWT_SECRET,
          { expiresIn: '15m' }
        );

        res.json({ accessToken });
      });

    } catch (err) {
      res.status(400).json({ message: "Refresh failed" });
    }
  });

  app.post(api.auth.logout.path, async (req, res) => {
    try {
      const { refreshToken } = api.auth.logout.input.parse(req.body);
      await storage.deleteRefreshToken(refreshToken);
      res.json({ message: "Logged out successfully" });
    } catch (err) {
      res.status(400).json({ message: "Logout failed" });
    }
  });

  app.get(api.auth.me.path, authenticateToken, async (req, res) => {
    const userId = (req as any).user.sub;
    const user = await storage.getUser(userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json(user);
  });

  // === Mood Routes ===

  app.post(api.moods.create.path, authenticateToken, authorizeRoles(UserRole.EMPLOYEE, UserRole.MANAGER), async (req, res) => {
    try {
      const input = api.moods.create.input.parse(req.body);
      const userId = (req as any).user.sub;
      const mood = await storage.createMood(userId, input);
      res.status(201).json(mood);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get(api.moods.list.path, authenticateToken, async (req, res) => {
    const userId = (req as any).user.sub;
    // Employees see own moods, Managers might see all (not implemented yet, just own for now)
    const moods = await storage.getMoodsByUser(userId);
    res.json(moods);
  });

  // === Group Routes ===

  app.post(api.groups.create.path, authenticateToken, authorizeRoles(UserRole.MANAGER), async (req, res) => {
    try {
      const input = api.groups.create.input.parse(req.body);
      const managerId = (req as any).user.sub;
      const group = await storage.createGroup({ ...input, managerId });
      res.status(201).json(group);
    } catch (err) {
      if (err instanceof z.ZodError) {
        return res.status(400).json({ message: err.errors[0].message });
      }
      res.status(500).json({ message: "Internal server error" });
    }
  });

  app.get(api.groups.list.path, authenticateToken, authorizeRoles(UserRole.MANAGER), async (req, res) => {
     const managerId = (req as any).user.sub;
     const groups = await storage.getGroupsByManager(managerId);
     res.json(groups);
  });

  // === SEED DATA ===
  if (process.env.NODE_ENV !== 'production') {
    const existingUser = await storage.getUserByEmail("manager@example.com");
    if (!existingUser) {
      console.log("Seeding database...");
      const manager = await storage.createUser({
        email: "manager@example.com",
        name: "Test Manager",
        googleId: "mock-manager-id",
        role: UserRole.MANAGER,
        status: "ACTIVE",
        profileImage: "https://api.dicebear.com/7.x/avataaars/svg?seed=manager"
      });
      const employee = await storage.createUser({
        email: "employee@example.com",
        name: "Test Employee",
        googleId: "mock-employee-id",
        role: UserRole.EMPLOYEE,
        status: "ACTIVE",
        profileImage: "https://api.dicebear.com/7.x/avataaars/svg?seed=employee"
      });
      console.log("Seeded Manager:", manager);
      console.log("Seeded Employee:", employee);
    }
  }

  return httpServer;
}
