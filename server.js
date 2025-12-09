const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const helmet = require('helmet');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { Server } = require('socket.io');
const http = require('http');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
    cors: {
        origin: process.env.FRONTEND_URL || 'http://localhost:3000',
        methods: ['GET', 'POST', 'PUT', 'DELETE']
    }
});

// Middleware
app.use(helmet());
app.use(cors({
    origin: process.env.FRONTEND_URL || 'http://localhost:3000',
    credentials: true
}));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Database connection
mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/parking_system', {
    useNewUrlParser: true,
    useUnifiedTopology: true,
})
.then(() => console.log('✅ MongoDB Connected Successfully!'))
.catch(err => console.error('❌ MongoDB Connection Error:', err));

// Mongoose Models
const UserSchema = new mongoose.Schema({
    name: { type: String, required: true },
    email: { type: String, required: true, unique: true },
    password: { type: String, required: true },
    role: { type: String, enum: ['user', 'admin'], default: 'user' },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

UserSchema.pre('save', async function(next) {
    if (!this.isModified('password')) return next();
    try {
        const salt = await bcrypt.genSalt(10);
        this.password = await bcrypt.hash(this.password, salt);
        next();
    } catch (error) {
        next(error);
    }
});

UserSchema.methods.comparePassword = async function(candidatePassword) {
    return await bcrypt.compare(candidatePassword, this.password);
};

const User = mongoose.model('User', UserSchema);

const ParkingAreaSchema = new mongoose.Schema({
    name: { type: String, required: true },
    address: { type: String, required: true },
    description: { type: String },
    capacity: { type: Number, required: true, min: 1 },
    location: {
        lat: Number,
        lng: Number
    },
    createdAt: { type: Date, default: Date.now },
    isActive: { type: Boolean, default: true }
});

const ParkingArea = mongoose.model('ParkingArea', ParkingAreaSchema);

const ParkingSlotSchema = new mongoose.Schema({
    areaId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingArea', required: true },
    label: { type: String, required: true },
    type: { type: String, enum: ['normal', 'disabled', 'reserved'], default: 'normal' },
    status: { type: String, enum: ['active', 'inactive', 'maintenance'], default: 'active' },
    createdAt: { type: Date, default: Date.now }
});

const ParkingSlot = mongoose.model('ParkingSlot', ParkingSlotSchema);

const BookingSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    slotId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingSlot', required: true },
    areaId: { type: mongoose.Schema.Types.ObjectId, ref: 'ParkingArea', required: true },
    startTime: { type: Date, required: true },
    endTime: { type: Date, required: true },
    status: { type: String, enum: ['booked', 'cancelled', 'completed'], default: 'booked' },
    referenceCode: { type: String, required: true, unique: true },
    amount: { type: Number, default: 0 },
    createdAt: { type: Date, default: Date.now },
    updatedAt: { type: Date, default: Date.now }
});

BookingSchema.index({ slotId: 1, startTime: 1, endTime: 1 });
BookingSchema.index({ userId: 1 });
BookingSchema.index({ status: 1 });

const Booking = mongoose.model('Booking', BookingSchema);

const FeedbackSchema = new mongoose.Schema({
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    name: { type: String },
    email: { type: String },
    message: { type: String, required: true },
    rating: { type: Number, min: 1, max: 5 },
    status: { type: String, enum: ['new', 'read', 'responded'], default: 'new' },
    response: {
        message: String,
        respondedAt: Date,
        respondedBy: mongoose.Schema.Types.ObjectId
    },
    createdAt: { type: Date, default: Date.now }
});

const Feedback = mongoose.model('Feedback', FeedbackSchema);

// Authentication Middleware
const authMiddleware = async (req, res, next) => {
    try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        
        if (!token) {
            return res.status(401).json({ error: 'Authentication required' });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findById(decoded.userId);

        if (!user) {
            return res.status(401).json({ error: 'User not found' });
        }

        req.user = user;
        req.token = token;
        next();
    } catch (error) {
        res.status(401).json({ error: 'Please authenticate' });
    }
};

const adminMiddleware = async (req, res, next) => {
    if (req.user.role !== 'admin') {
        return res.status(403).json({ error: 'Admin access required' });
    }
    next();
};

// Generate Reference Code
function generateReferenceCode() {
    const date = new Date();
    const dateStr = date.toISOString().split('T')[0].replace(/-/g, '');
    const random = Math.floor(1000 + Math.random() * 9000);
    return `BK-${dateStr}-${random}`;
}

// Socket.IO Connection
io.on('connection', (socket) => {
    console.log('🔌 New client connected:', socket.id);

    socket.on('subscribe_area', (areaId) => {
        socket.join(`area:${areaId}`);
        console.log(`📡 Socket ${socket.id} subscribed to area ${areaId}`);
    });

    socket.on('unsubscribe_area', (areaId) => {
        socket.leave(`area:${areaId}`);
        console.log(`📡 Socket ${socket.id} unsubscribed from area ${areaId}`);
    });

    socket.on('disconnect', () => {
        console.log('🔌 Client disconnected:', socket.id);
    });
});

// Helper function to emit availability updates
function emitAvailabilityUpdate(areaId, slotId, status) {
    io.to(`area:${areaId}`).emit('availability_update', {
        areaId,
        slotId,
        status,
        timestamp: new Date().toISOString()
    });
}

// ==================== API ROUTES ====================

// Health Check
app.get('/api/v1/health', (req, res) => {
    res.json({ 
        status: 'ok',
        timestamp: new Date().toISOString(),
        database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected'
    });
});

// ==================== AUTH ROUTES ====================

// Register
app.post('/api/v1/auth/register', async (req, res) => {
    try {
        const { name, email, password } = req.body;

        // Check if user exists
        const existingUser = await User.findOne({ email });
        if (existingUser) {
            return res.status(400).json({ error: 'Email already registered' });
        }

        // Create user
        const user = new User({
            name,
            email,
            password,
            role: email === 'admin@parkeasy.com' ? 'admin' : 'user'
        });

        await user.save();

        // Generate token
        const token = jwt.sign(
            { userId: user._id, email: user.email, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.status(201).json({
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            },
            token
        });
    } catch (error) {
        console.error('Registration error:', error);
        res.status(500).json({ error: 'Registration failed' });
    }
});

// Login
app.post('/api/v1/auth/login', async (req, res) => {
    try {
        const { email, password } = req.body;

        // Find user
        const user = await User.findOne({ email });
        if (!user) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Check password
        const isMatch = await user.comparePassword(password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Invalid credentials' });
        }

        // Generate token
        const token = jwt.sign(
            { userId: user._id, email: user.email, role: user.role },
            process.env.JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            user: {
                id: user._id,
                name: user.name,
                email: user.email,
                role: user.role
            },
            token
        });
    } catch (error) {
        console.error('Login error:', error);
        res.status(500).json({ error: 'Login failed' });
    }
});

// Get Profile
app.get('/api/v1/auth/profile', authMiddleware, async (req, res) => {
    try {
        res.json({
            user: {
                id: req.user._id,
                name: req.user.name,
                email: req.user.email,
                role: req.user.role,
                createdAt: req.user.createdAt
            }
        });
    } catch (error) {
        res.status(500).json({ error: 'Failed to get profile' });
    }
});

// ==================== PARKING AREAS ROUTES ====================

// Get all parking areas
app.get('/api/v1/areas', async (req, res) => {
    try {
        const areas = await ParkingArea.find({ isActive: true });
        
        const areasWithAvailability = await Promise.all(
            areas.map(async (area) => {
                const slots = await ParkingSlot.find({ areaId: area._id, status: 'active' });
                const bookedSlots = await Booking.countDocuments({
                    areaId: area._id,
                    status: 'booked',
                    endTime: { $gt: new Date() }
                });
                
                return {
                    id: area._id,
                    name: area.name,
                    address: area.address,
                    description: area.description,
                    capacity: area.capacity,
                    totalSlots: slots.length,
                    availableSlots: slots.length - bookedSlots,
                    slots: slots.map(s => ({
                        id: s._id,
                        label: s.label,
                        type: s.type,
                        status: s.status
                    }))
                };
            })
        );

        res.json(areasWithAvailability);
    } catch (error) {
        console.error('Error fetching areas:', error);
        res.status(500).json({ error: 'Failed to fetch parking areas' });
    }
});

// Get single area with slots
app.get('/api/v1/areas/:areaId', async (req, res) => {
    try {
        const { areaId } = req.params;
        
        const area = await ParkingArea.findById(areaId);
        if (!area || !area.isActive) {
            return res.status(404).json({ error: 'Parking area not found' });
        }

        const slots = await ParkingSlot.find({ areaId: area._id });
        const bookedSlots = await Booking.find({
            areaId: area._id,
            status: 'booked',
            endTime: { $gt: new Date() }
        }).select('slotId');

        const bookedSlotIds = bookedSlots.map(b => b.slotId.toString());

        const slotsWithStatus = slots.map(slot => ({
            id: slot._id,
            label: slot.label,
            type: slot.type,
            status: slot.status,
            isAvailable: !bookedSlotIds.includes(slot._id.toString()) && slot.status === 'active'
        }));

        res.json({
            area: {
                id: area._id,
                name: area.name,
                address: area.address,
                description: area.description,
                capacity: area.capacity
            },
            slots: slotsWithStatus,
            availableCount: slotsWithStatus.filter(s => s.isAvailable).length,
            totalSlots: slots.length
        });
    } catch (error) {
        console.error('Error fetching area:', error);
        res.status(500).json({ error: 'Failed to fetch parking area' });
    }
});

// ==================== BOOKINGS ROUTES ====================

// Create booking
app.post('/api/v1/bookings', authMiddleware, async (req, res) => {
    try {
        const { slotId, startTime, endTime, areaId } = req.body;
        const userId = req.user._id;

        // Validate time
        const start = new Date(startTime);
        const end = new Date(endTime);
        const now = new Date();

        if (start < now) {
            return res.status(400).json({ error: 'Booking start time must be in the future' });
        }

        if (end <= start) {
            return res.status(400).json({ error: 'End time must be after start time' });
        }

        // Check slot availability
        const overlappingBooking = await Booking.findOne({
            slotId,
            status: 'booked',
            $or: [
                { startTime: { $lt: end }, endTime: { $gt: start } }
            ]
        });

        if (overlappingBooking) {
            return res.status(400).json({ error: 'Selected slot is not available for the requested time' });
        }

        // Verify slot exists
        const slot = await ParkingSlot.findById(slotId);
        if (!slot || slot.status !== 'active') {
            return res.status(404).json({ error: 'Parking slot not found or inactive' });
        }

        // Verify area exists
        const area = await ParkingArea.findById(areaId);
        if (!area || !area.isActive) {
            return res.status(404).json({ error: 'Parking area not found or inactive' });
        }

        // Generate reference code
        const referenceCode = generateReferenceCode();

        // Calculate amount (simplified: $5 per hour)
        const hours = Math.ceil((end - start) / (1000 * 60 * 60));
        const amount = hours * 5;

        // Create booking
        const booking = new Booking({
            userId,
            slotId,
            areaId,
            startTime: start,
            endTime: end,
            referenceCode,
            amount
        });

        await booking.save();

        // Emit real-time update
        emitAvailabilityUpdate(areaId, slotId, 'booked');

        res.status(201).json({
            message: 'Booking created successfully',
            booking: {
                id: booking._id,
                referenceCode: booking.referenceCode,
                slotId: booking.slotId,
                areaId: booking.areaId,
                startTime: booking.startTime,
                endTime: booking.endTime,
                status: booking.status,
                amount: booking.amount
            }
        });
    } catch (error) {
        console.error('Booking error:', error);
        res.status(500).json({ error: 'Failed to create booking' });
    }
});

// Get user bookings
app.get('/api/v1/bookings', authMiddleware, async (req, res) => {
    try {
        const userId = req.user._id;
        const { status, upcoming } = req.query;

        let query = { userId };

        if (status) {
            query.status = status;
        }

        if (upcoming === 'true') {
            query.endTime = { $gt: new Date() };
        }

        const bookings = await Booking.find(query)
            .populate('slotId', 'label type')
            .populate('areaId', 'name address')
            .sort({ startTime: -1 });

        const formattedBookings = bookings.map(booking => ({
            id: booking._id,
            referenceCode: booking.referenceCode,
            area: {
                id: booking.areaId._id,
                name: booking.areaId.name,
                address: booking.areaId.address
            },
            slot: {
                id: booking.slotId._id,
                label: booking.slotId.label,
                type: booking.slotId.type
            },
            startTime: booking.startTime,
            endTime: booking.endTime,
            status: booking.status,
            amount: booking.amount,
            createdAt: booking.createdAt
        }));

        res.json({
            bookings: formattedBookings,
            count: formattedBookings.length
        });
    } catch (error) {
        console.error('Error fetching bookings:', error);
        res.status(500).json({ error: 'Failed to fetch bookings' });
    }
});

// Cancel booking
app.delete('/api/v1/bookings/:bookingId', authMiddleware, async (req, res) => {
    try {
        const { bookingId } = req.params;
        const userId = req.user._id;

        const booking = await Booking.findById(bookingId)
            .populate('slotId', 'label')
            .populate('areaId', 'name');

        if (!booking) {
            return res.status(404).json({ error: 'Booking not found' });
        }

        // Check if user owns the booking or is admin
        if (booking.userId.toString() !== userId.toString() && req.user.role !== 'admin') {
            return res.status(403).json({ error: 'Access denied' });
        }

        // Update booking status
        booking.status = 'cancelled';
        booking.updatedAt = new Date();
        await booking.save();

        // Emit real-time update
        emitAvailabilityUpdate(booking.areaId._id, booking.slotId._id, 'available');

        res.json({
            message: 'Booking cancelled successfully',
            booking: {
                id: booking._id,
                referenceCode: booking.referenceCode,
                status: booking.status
            }
        });
    } catch (error) {
        console.error('Cancellation error:', error);
        res.status(500).json({ error: 'Failed to cancel booking' });
    }
});

// ==================== ADMIN ROUTES ====================

// Get admin stats
app.get('/api/v1/admin/stats', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const tomorrow = new Date(today);
        tomorrow.setDate(tomorrow.getDate() + 1);

        const stats = {
            todayBookings: await Booking.countDocuments({
                createdAt: { $gte: today, $lt: tomorrow },
                status: 'booked'
            }),
            totalUsers: await User.countDocuments(),
            availableSpaces: await ParkingSlot.countDocuments({ status: 'active' }) - 
                           await Booking.countDocuments({ status: 'booked', endTime: { $gt: new Date() } }),
            todayRevenue: await Booking.aggregate([
                {
                    $match: {
                        createdAt: { $gte: today, $lt: tomorrow },
                        status: 'booked'
                    }
                },
                {
                    $group: {
                        _id: null,
                        total: { $sum: '$amount' }
                    }
                }
            ]).then(result => result[0]?.total || 0),
            satisfactionRate: 95, // Mock data
            pendingBookings: await Booking.countDocuments({ status: 'booked' }),
            newUsers: await User.countDocuments({
                createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
            }),
            unreadFeedback: await Feedback.countDocuments({ status: 'new' })
        };

        res.json(stats);
    } catch (error) {
        console.error('Error fetching stats:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
});

// Get all bookings (admin)
app.get('/api/v1/admin/bookings', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const bookings = await Booking.find()
            .populate('userId', 'name email')
            .populate('slotId', 'label')
            .populate('areaId', 'name')
            .sort({ createdAt: -1 });

        res.json(bookings.map(booking => ({
            id: booking._id,
            referenceCode: booking.referenceCode,
            user: booking.userId ? {
                id: booking.userId._id,
                name: booking.userId.name,
                email: booking.userId.email
            } : null,
            area: booking.areaId ? {
                id: booking.areaId._id,
                name: booking.areaId.name
            } : null,
            slot: booking.slotId ? {
                id: booking.slotId._id,
                label: booking.slotId.label
            } : null,
            startTime: booking.startTime,
            endTime: booking.endTime,
            status: booking.status,
            amount: booking.amount,
            createdAt: booking.createdAt
        })));
    } catch (error) {
        console.error('Error fetching admin bookings:', error);
        res.status(500).json({ error: 'Failed to fetch bookings' });
    }
});

// Get all users (admin)
app.get('/api/v1/admin/users', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const users = await User.find().select('-password').sort({ createdAt: -1 });
        res.json(users);
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Failed to fetch users' });
    }
});

// ==================== FEEDBACK ROUTES ====================

// Submit feedback
app.post('/api/v1/feedback', async (req, res) => {
    try {
        const { name, email, message, rating } = req.body;
        
        const feedback = new Feedback({
            name,
            email,
            message,
            rating,
            status: 'new'
        });

        await feedback.save();

        res.status(201).json({
            message: 'Feedback submitted successfully',
            feedback: {
                id: feedback._id,
                status: feedback.status
            }
        });
    } catch (error) {
        console.error('Feedback error:', error);
        res.status(500).json({ error: 'Failed to submit feedback' });
    }
});

// Get all feedback (admin)
app.get('/api/v1/admin/feedback', authMiddleware, adminMiddleware, async (req, res) => {
    try {
        const feedback = await Feedback.find().sort({ createdAt: -1 });
        res.json(feedback);
    } catch (error) {
        console.error('Error fetching feedback:', error);
        res.status(500).json({ error: 'Failed to fetch feedback' });
    }
});

// ==================== SEED INITIAL DATA ====================

async function seedInitialData() {
    try {
        // Check if admin exists
        const adminExists = await User.findOne({ email: 'admin@parkeasy.com' });
        if (!adminExists) {
            const admin = new User({
                name: 'Admin User',
                email: 'admin@parkeasy.com',
                password: 'admin123',
                role: 'admin'
            });
            await admin.save();
            console.log('👑 Admin user created');
        }

        // Check if parking areas exist
        const areasCount = await ParkingArea.countDocuments();
        if (areasCount === 0) {
            // Create parking areas
            const area1 = new ParkingArea({
                name: 'Downtown Mall Parking',
                address: '123 Main Street, Downtown',
                description: 'Secure parking near shopping mall',
                capacity: 100
            });

            const area2 = new ParkingArea({
                name: 'Tech Park Garage',
                address: '456 Innovation Drive',
                description: 'Multi-level parking for tech park',
                capacity: 150
            });

            const area3 = new ParkingArea({
                name: 'Central Station Parking',
                address: '789 Transit Avenue',
                description: '24/7 parking near central station',
                capacity: 200
            });

            await Promise.all([area1.save(), area2.save(), area3.save()]);

            // Create parking slots for each area
            const areas = await ParkingArea.find();
            
            for (const area of areas) {
                const slots = [];
                for (let i = 1; i <= 20; i++) {
                    let type = 'normal';
                    if (i <= 2) type = 'disabled';
                    if (i === 3 || i === 4) type = 'reserved';

                    slots.push({
                        areaId: area._id,
                        label: `A-${i.toString().padStart(2, '0')}`,
                        type: type,
                        status: 'active'
                    });
                }
                await ParkingSlot.insertMany(slots);
            }

            console.log('🚗 Initial parking data seeded');
        }
    } catch (error) {
        console.error('Seeding error:', error);
    }
}

// ==================== START SERVER ====================

const PORT = process.env.PORT || 5000;

server.listen(PORT, async () => {
    console.log(`🚀 Server running on port ${PORT}`);
    console.log(`📡 API URL: http://localhost:${PORT}`);
    console.log(`🔌 Socket.IO: ws://localhost:${PORT}`);
    
    // Seed initial data
    await seedInitialData();
});

module.exports = { app, io };