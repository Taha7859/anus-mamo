const { body, param, validationResult } = require('express-validator');

const validate = (validations) => {
    return async (req, res, next) => {
        await Promise.all(validations.map(validation => validation.run(req)));

        const errors = validationResult(req);
        if (errors.isEmpty()) {
            return next();
        }

        res.status(400).json({ errors: errors.array() });
    };
};

// Validation rules
const registerValidation = validate([
    body('name').trim().notEmpty().withMessage('Name is required'),
    body('email').isEmail().normalizeEmail().withMessage('Valid email is required'),
    body('password').isLength({ min: 6 }).withMessage('Password must be at least 6 characters')
]);

const loginValidation = validate([
    body('email').isEmail().normalizeEmail(),
    body('password').notEmpty()
]);

const bookingValidation = validate([
    body('slotId').notEmpty().withMessage('Slot ID is required'),
    body('startTime').isISO8601().toDate().withMessage('Valid start time is required'),
    body('endTime').isISO8601().toDate().withMessage('Valid end time is required'),
    body('areaId').notEmpty().withMessage('Area ID is required')
]);

const feedbackValidation = validate([
    body('message').trim().notEmpty().withMessage('Message is required'),
    body('email').optional().isEmail().normalizeEmail(),
    body('name').optional().trim()
]);

module.exports = {
    registerValidation,
    loginValidation,
    bookingValidation,
    feedbackValidation,
    validate
};