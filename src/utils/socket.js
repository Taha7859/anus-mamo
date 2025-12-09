const socketIO = require('socket.io');

class SocketService {
    constructor() {
        this.io = null;
        this.roomPrefix = 'area:';
    }

    initialize(server) {
        this.io = socketIO(server, {
            cors: {
                origin: process.env.FRONTEND_URL || 'http://localhost:3000',
                methods: ['GET', 'POST']
            }
        });

        this.io.on('connection', (socket) => {
            console.log('New client connected:', socket.id);

            // Subscribe to area updates
            socket.on('subscribe_area', (areaId) => {
                const room = `${this.roomPrefix}${areaId}`;
                socket.join(room);
                console.log(`Socket ${socket.id} joined room ${room}`);
            });

            // Unsubscribe from area
            socket.on('unsubscribe_area', (areaId) => {
                const room = `${this.roomPrefix}${areaId}`;
                socket.leave(room);
                console.log(`Socket ${socket.id} left room ${room}`);
            });

            socket.on('disconnect', () => {
                console.log('Client disconnected:', socket.id);
            });
        });
    }

    emitAvailabilityUpdate(areaId, slotId, status) {
        if (!this.io) return;

        const room = `${this.roomPrefix}${areaId}`;
        this.io.to(room).emit('availability_update', {
            areaId,
            slotId,
            status,
            timestamp: new Date().toISOString()
        });
    }

    emitNewBooking(areaId, booking) {
        if (!this.io) return;

        const room = `${this.roomPrefix}${areaId}`;
        this.io.to(room).emit('new_booking', {
            areaId,
            booking,
            timestamp: new Date().toISOString()
        });
    }

    emitBookingCancelled(areaId, booking) {
        if (!this.io) return;

        const room = `${this.roomPrefix}${areaId}`;
        this.io.to(room).emit('booking_cancelled', {
            areaId,
            booking,
            timestamp: new Date().toISOString()
        });
    }
}

module.exports = new SocketService();