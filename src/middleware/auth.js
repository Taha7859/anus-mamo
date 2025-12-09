const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Log = require('../models/Log');

const auth = async (req, res, next) => {
    try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        
        if (!token) {
            throw new Error();
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findOne({ _id: decoded.userId });

        if (!user) {
            throw new Error();
        }

        req.token = token;
        req.user = user;
        next();
    } catch (error) {
        res.status(401).json({ error: 'Please authenticate' });
    }
};

const adminAuth = async (req, res, next) => {
    try {
        const token = req.header('Authorization')?.replace('Bearer ', '');
        
        if (!token) {
            throw new Error();
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);
        const user = await User.findOne({ _id: decoded.userId });

        if (!user || user.role !== 'admin') {
            throw new Error();
        }

        req.token = token;
        req.user = user;
        next();
    } catch (error) {
        res.status(403).json({ error: 'Admin access required' });
    }
};

// Logging middleware
const logger = async (req, res, next) => {
    const start = Date.now();
    
    res.on('finish', async () => {
        try {
            const log = new Log({
                eventType: 'api_request',
                userId: req.user?._id,
                details: {
                    method: req.method,
                    url: req.url,
                    statusCode: res.statusCode,
                    duration: Date.now() - start,
                    body: req.method !== 'GET' ? req.body : undefined
                },
                ipAddress: req.ip,
                userAgent: req.get('user-agent')
            });
            await log.save();
        } catch (error) {
            console.error('Logging error:', error);
        }
    });
    
    next();
};

module.exports = { auth, adminAuth, logger };